import { Effect, Option } from "effect";
import { verifyAuthenticationResponse as verify_assertion, verifyRegistrationResponse as verify_attestation } from "@simplewebauthn/server";
import {
  COSEALG,
  decodeAttestationObject as decode_attestation_object,
  isoBase64URL as iso_base64url,
  isoCBOR as iso_cbor,
} from "@simplewebauthn/server/helpers";
import { base64url_encode, random_bytes } from "../crypto.ts";
import { PASSKEY_REQUEST_TTL_SECONDS, RATE_WINDOW_SECONDS } from "../constants.ts";
import type { PasskeyAssertion, PasskeyAttestation } from "../contracts/v1.ts";
import { bad_request, conflict, forbidden, gone, not_found, unauthorized } from "../errors.ts";
import { new_id } from "../ids.ts";
import { AppConfigTag, DbTag, TxTag, db_run } from "./deps.ts";
import { check_budget } from "./ratelimit.ts";
import { record } from "./activity.ts";
import { notify, SecurityNotice } from "./notices.ts";
import { assert_second_factor, open_session, type SessionPrincipal } from "./auth.ts";
import type { Requester } from "./sign-in.ts";
import claim_passkey_user from "../db/queries/accounts/claim-passkey-user.sql";
import count_methods from "../db/queries/sign-in/count-sign-in-methods.sql";
import retire_email from "../db/queries/sign-in/retire-email.sql";
import lock_account_status from "../db/queries/accounts/lock-account-status.sql";
import get_by_credential from "../db/queries/passkeys/get-by-credential.sql";
import insert_passkey from "../db/queries/passkeys/insert.sql";
import insert_request from "../db/queries/passkeys/insert-request.sql";
import list_by_account from "../db/queries/passkeys/list-by-account.sql";
import list_credential_ids from "../db/queries/passkeys/list-credential-ids.sql";
import revoke_by_id from "../db/queries/passkeys/revoke.sql";
import take_registration_request from "../db/queries/passkeys/take-registration-request.sql";
import take_sign_in_request from "../db/queries/passkeys/take-sign-in-request.sql";
import use_passkey from "../db/queries/passkeys/use.sql";

export const RP_NAME = "Artisan Street";
const SUPPORTED_ALGORITHMS = [COSEALG.ES256, COSEALG.EdDSA, COSEALG.RS256];

const unverified = (cause?: unknown) => unauthorized("passkey could not be verified", { cause });

export const log_rejection = (request_id: string) => (error: { readonly cause?: unknown }) =>
  Effect.logWarning("passkey verification failed").pipe(
    Effect.annotateLogs({
      request_id,
      reason: error.cause instanceof Error && "code" in error.cause ? String(error.cause.code) : "invalid",
    }),
  );

const start_request = (account_id: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const id = new_id("pkreq");
    const challenge = base64url_encode(random_bytes(32));
    const expires_at = new Date(cfg.now() + PASSKEY_REQUEST_TTL_SECONDS * 1000).toISOString();
    yield* db_run(() => insert_request.run(db, { id, account_id, challenge, expires_at }));
    return { request_id: id, challenge, rp_id: cfg.relying_party.id, expires_at };
  });

const live_challenge = (taken: { readonly challenge: string } | null) =>
  taken ? Effect.succeed(taken.challenge) : Effect.fail(gone("passkey request expired or already used"));

const take_sign_in_challenge = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = new Date((yield* AppConfigTag).now()).toISOString();
    return yield* live_challenge(yield* db_run(() => take_sign_in_request.run(db, { id, now })));
  });

const take_registration_challenge = (id: string, account_id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = new Date((yield* AppConfigTag).now()).toISOString();
    return yield* live_challenge(yield* db_run(() => take_registration_request.run(db, { id, account_id, now })));
  });

const require_step_up = (principal: SessionPrincipal, totp_code: string | undefined) =>
  Effect.gen(function* () {
    if (principal.totp_enrolled) return yield* assert_second_factor(principal.account_id, { totp_code });
    if (principal.phone_enrolled && !principal.totp_verified_at)
      return yield* Effect.fail(forbidden("sign in again with your phone"));
  });

export const start_sign_in = (ip: string | null) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const now_ms = cfg.now();
    if (ip) yield* check_budget(`passkey:ip:${ip}`, RATE_WINDOW_SECONDS, 30, now_ms);
    yield* check_budget("passkey:global", RATE_WINDOW_SECONDS, 600, now_ms);
    return yield* start_request(null);
  });

export const finish_sign_in = (opts: {
  readonly request_id: string;
  readonly credential: PasskeyAssertion;
  readonly requester: Requester;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const { credential } = opts;
    const challenge = yield* take_sign_in_challenge(opts.request_id);
    const passkey = yield* db_run(() => get_by_credential.run(db, { credential_id: credential.id }));
    if (!passkey) return yield* Effect.fail(not_found("unknown passkey"));
    if (passkey.passkey_handle !== credential.user_handle) return yield* Effect.fail(unverified());
    const { verified, authenticationInfo: info } = yield* Effect.tryPromise({
      try: () =>
        verify_assertion({
          response: {
            id: credential.id,
            rawId: credential.id,
            type: "public-key",
            clientExtensionResults: {},
            response: {
              clientDataJSON: credential.client_data_json,
              authenticatorData: credential.authenticator_data,
              signature: credential.signature,
              userHandle: credential.user_handle,
            },
          },
          expectedChallenge: challenge,
          expectedOrigin: [...cfg.relying_party.origins],
          expectedRPID: cfg.relying_party.id,
          requireUserVerification: true,
          credential: {
            id: credential.id,
            publicKey: new Uint8Array(passkey.public_key),
            counter: Number(passkey.sign_count),
          },
        }),
      catch: unverified,
    }).pipe(Effect.tapError(log_rejection(opts.request_id)));
    if (!verified) return yield* Effect.fail(unverified());

    const gate = Effect.gen(function* () {
      const { db: tx_db } = yield* DbTag;
      const account = yield* db_run(() => lock_account_status.run(tx_db, { id: passkey.account_id }));
      if (!account) return yield* Effect.fail(not_found("unknown passkey"));
      if (account.disabled_at && account.has_provider) return yield* Effect.fail(forbidden("sign in again with your linked provider"));
      const used = yield* db_run(() =>
        use_passkey.run(tx_db, {
          id: passkey.id,
          sign_count: info.newCounter,
          now: new Date(cfg.now()).toISOString() }),
      );
      if (!used) return yield* Effect.fail(unverified());
      return passkey.account_id;
    });
    return yield* open_session(gate, {
      totp_verified: true,
      ip: opts.requester.ip,
      user_agent: opts.requester.user_agent,
      event: "login.passkey" });
  });

export const start_registration = (principal: SessionPrincipal, totp_code: string | undefined) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const { account_id } = principal;
    yield* check_budget(`passkey:account:${account_id}`, RATE_WINDOW_SECONDS, 30, cfg.now());
    yield* require_step_up(principal, totp_code);
    const user = yield* db_run(() =>
      claim_passkey_user.run(db, { id: account_id, handle: base64url_encode(random_bytes(32)) }),
    );
    if (!user?.passkey_handle) return yield* Effect.fail(gone("account is deleted"));
    const existing = yield* db_run(() => list_credential_ids.run(db, { account_id }));
    const request = yield* start_request(account_id);
    return {
      ...request,
      rp_name: RP_NAME,
      user: { id: user.passkey_handle, name: user.email, display_name: user.display_name || user.email },
      exclude: existing.map((row) => row.credential_id),
    };
  });

const discard_attestation_statement = (attestation_object: string) =>
  iso_base64url.fromBuffer(
    iso_cbor.encode(
      new Map<string, string | Uint8Array | Map<string, never>>([
        ["fmt", "none"],
        ["attStmt", new Map<string, never>()],
        ["authData", decode_attestation_object(iso_base64url.toBuffer(attestation_object)).get("authData")],
      ]),
    ),
  );

export const verify_new_credential = (challenge: string, credential: PasskeyAttestation) =>
  Effect.gen(function* () {
    const { relying_party } = yield* AppConfigTag;
    const result = yield* Effect.tryPromise({
      try: async () =>
        verify_attestation({
          response: {
            id: credential.id,
            rawId: credential.id,
            type: "public-key",
            clientExtensionResults: {},
            response: {
              clientDataJSON: credential.client_data_json,
              attestationObject: discard_attestation_statement(credential.attestation_object),
            },
          },
          expectedChallenge: challenge,
          expectedOrigin: [...relying_party.origins],
          expectedRPID: relying_party.id,
          requireUserVerification: true,
          supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
        }),
      catch: (cause) => bad_request("passkey could not be verified", { cause }),
    });
    return yield* Option.fromNullable(result.registrationInfo?.credential).pipe(
      Option.filter((verified) => result.verified && verified.id === credential.id),
      Effect.mapError(() => bad_request("passkey could not be verified")),
    );
  });

export const save_credential = (
  account_id: string,
  verified: Effect.Effect.Success<ReturnType<typeof verify_new_credential>>,
  name: string,
) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const added = yield* db_run(() =>
      insert_passkey.run(db, {
        id: new_id("pky"),
        account_id,
        credential_id: verified.id,
        public_key: verified.publicKey,
        sign_count: verified.counter,
        name: name.trim(),
      }),
    );
    if (!added) return yield* Effect.fail(conflict("passkey is already registered"));
    return added;
  });

export const finish_registration = (opts: {
  readonly account_id: string;
  readonly request_id: string;
  readonly name: string;
  readonly credential: PasskeyAttestation;
  readonly ip: string | null;
}) =>
  Effect.gen(function* () {
    const { account_id } = opts;
    const tx = yield* TxTag;
    const challenge = yield* take_registration_challenge(opts.request_id, account_id);
    const verified = yield* verify_new_credential(challenge, opts.credential).pipe(
      Effect.tapError(log_rejection(opts.request_id)),
    );
    const passkey = yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const owner = yield* db_run(() => lock_account_status.run(db, { id: account_id }));
        if (!owner || owner.disabled_at) return yield* Effect.fail(forbidden("sign in again to add a passkey"));
        const added = yield* save_credential(account_id, verified, opts.name);
        yield* db_run(() => retire_email.run(db, { account_id }));
        return added;
      }),
    );
    yield* record(account_id, "passkey.added", { detail: { passkey_id: passkey.id, name: passkey.name }, ip: opts.ip });
    return { passkey };
  });

export const list_passkeys = (account_id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    return { passkeys: yield* db_run(() => list_by_account.run(db, { account_id })) };
  });

export const revoke_passkey = (
  principal: SessionPrincipal,
  id: string,
  totp_code: string | undefined,
  ip: string | null,
) =>
  Effect.gen(function* () {
    const { account_id } = principal;
    yield* require_step_up(principal, totp_code);
    const tx = yield* TxTag;
    const revoked = yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const owner = yield* db_run(() => lock_account_status.run(db, { id: account_id }));
        if (!owner || owner.disabled_at) return yield* Effect.fail(forbidden("sign in again to remove a passkey"));
        const removed = yield* db_run(() => revoke_by_id.run(db, { id, account_id }));
        if (!removed) return yield* Effect.fail(not_found("passkey not found"));
        const { n } = yield* db_run(() => count_methods.run(db, { account_id }));
        if (n === 0) return yield* Effect.fail(conflict("add another sign-in method before removing this passkey"));
        return removed;
      }),
    );
    yield* record(account_id, "passkey.revoked", { detail: { passkey_id: revoked.id, name: revoked.name }, ip });
    yield* notify(account_id, SecurityNotice.SignInMethodRemoved({ method: "passkey" }));
    return { revoked: true };
  });
