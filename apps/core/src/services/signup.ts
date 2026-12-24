import { Effect, Option } from "effect";
import { generateHOTP as generate_hotp, verifyHOTP as verify_hotp } from "@oslojs/otp";
import { MAGIC_LINK_TTL_SECONDS, PASSKEY_REQUEST_TTL_SECONDS, RATE_WINDOW_SECONDS } from "../constants.ts";
import type { SignupFinishReq, SignupOptionsReq, SignupUsernameReq } from "../contracts/v1.ts";
import { base64url_encode, decrypt_with_key, encrypt_with_key, random_bytes } from "../crypto.ts";
import get_account from "../db/queries/accounts/get-account-by-email.sql";
import attempt from "../db/queries/signup/attempt.sql";
import challenge_for from "../db/queries/signup/challenge.sql";
import insert_account from "../db/queries/signup/insert-account.sql";
import insert_code from "../db/queries/signup/insert-code.sql";
import insert_request from "../db/queries/signup/insert-request.sql";
import take_code from "../db/queries/signup/take-code.sql";
import take_request from "../db/queries/signup/take-request.sql";
import check_username from "../db/queries/signup/username.sql";
import { bad_request, conflict, forbidden, gone, internal, unauthorized } from "../errors.ts";
import { new_id } from "../ids.ts";
import { open_session } from "./auth.ts";
import { AppConfigTag, DbTag, db_run } from "./deps.ts";
import { MailTag } from "./mail.ts";
import { log_rejection, RP_NAME, save_credential, verify_new_credential } from "./passkeys.ts";
import { check_budget } from "./ratelimit.ts";
import type { Requester } from "./sign-in.ts";

const purpose = (id: string) => "signup verification v1:" + id;
const token = () => base64url_encode(random_bytes(32));
const expired = () => gone("Start again with a new verification code.");
const taken = () => conflict("An account already uses this email. Sign in to continue.");
const required = <A,>(value: A | null) => Option.fromNullable(value).pipe(Effect.mapError(expired));

export const start = (address: string, ip: string | null) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const { db } = yield* DbTag;
    const mailer = yield* MailTag;
    const email = address.trim().toLowerCase();
    const now = cfg.now();
    yield* check_budget("signup:email:" + email, RATE_WINDOW_SECONDS, 10, now);
    if (ip) yield* check_budget("signup:ip:" + ip, RATE_WINDOW_SECONDS, 20, now);
    yield* check_budget("signup:global", RATE_WINDOW_SECONDS, 200, now);

    const id = token();
    const secret = random_bytes(20);
    const expires_at = new Date(now + MAGIC_LINK_TTL_SECONDS * 1000).toISOString();
    const { encrypted, code } = yield* Effect.try({
      try: () => ({
        encrypted: encrypt_with_key(cfg.master_key.raw, secret, purpose(id)),
        code: generate_hotp(secret, 0n, 6),
      }),
      catch: (cause) => internal("could not prepare the verification code", { cause }),
    });
    yield* db_run(() => insert_code.run(db, { id, email, secret: encrypted, expires_at }));
    yield* mailer.send({
      to: email,
      subject: "Verify your email for Artisan",
      text:
        "Enter this code in Artisan to verify your email address. It expires in 15 minutes.\n\n" +
        code + "\n\nThis code cannot sign you in. If you did not ask for it, ignore this message.",
      confirm_url: cfg.auth_public_base_url ?? cfg.public_base_url,
    });
    return { request_id: id, expires_at };
  });

export const username = ({ request_id: id, username }: typeof SignupUsernameReq.Type, ip: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const time = (yield* AppConfigTag).now();
    yield* check_budget("signup:username:global", RATE_WINDOW_SECONDS, 12000, time);
    if (ip) yield* check_budget("signup:username:ip:" + ip, RATE_WINDOW_SECONDS, 240, time);
    const now = new Date(time).toISOString();
    return yield* required(yield* db_run(() => check_username.run(db, { id, username, now })));
  });

export const options = (input: typeof SignupOptionsReq.Type) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const { db } = yield* DbTag;
    const display_name = input.display_name.trim();
    if (!display_name) return yield* Effect.fail(bad_request("Enter a display name."));
    const id = input.request_id;
    const now = new Date(cfg.now()).toISOString();
    const row = yield* required(yield* db_run(() => attempt.run(db, { id, now })));
    const valid = yield* Effect.try({
      try: () => verify_hotp(
        decrypt_with_key(cfg.master_key.raw, new Uint8Array(row.secret), purpose(id)), 0n, 6, input.code,
      ),
      catch: (cause) => internal("could not verify the code", { cause }),
    });
    if (!valid) return yield* Effect.fail(unauthorized("That verification code is incorrect."));
    const { email } = yield* required(yield* db_run(() => take_code.run(db, { id, now })));
    if (yield* db_run(() => get_account.run(db, { email }))) return yield* Effect.fail(taken());

    const request_id = new_id("pkreq");
    const challenge = token();
    const user_handle = token();
    const expires_at = new Date(cfg.now() + PASSKEY_REQUEST_TTL_SECONDS * 1000).toISOString();
    yield* db_run(() =>
      insert_request.run(db, { id: request_id, email, display_name, user_handle, challenge, expires_at }),
    );
    return {
      request_id,
      challenge,
      rp_id: cfg.relying_party.id,
      rp_name: RP_NAME,
      user: { id: user_handle, name: email, display_name },
      exclude: [],
      expires_at,
    };
  });

export const finish = (input: typeof SignupFinishReq.Type, requester: Requester) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const id = input.request_id;
    const key = () => ({ id, now: new Date(cfg.now()).toISOString() });
    const { challenge } = yield* required(yield* db_run(() => challenge_for.run(db, key())));
    const verified = yield* verify_new_credential(challenge, input.credential).pipe(
      Effect.tapError(log_rejection(id)),
      Effect.tapError(() => db_run(() => take_request.run(db, key()))),
    );
    const gate = Effect.gen(function* () {
      const { db } = yield* DbTag;
      const owner = yield* required(yield* db_run(() => take_request.run(db, key())));
      const account = yield* db_run(() =>
        insert_account.run(db, { ...owner, id: new_id("acct"), username: input.username }),
      );
      if (!account) {
        const existing = yield* db_run(() => get_account.run(db, { email: owner.email }));
        return yield* Effect.fail(existing
          ? forbidden("An account already uses this email. Sign in to continue.")
          : conflict("That username is already taken."));
      }
      yield* save_credential(account.id, verified, "Passkey");
      return account.id;
    });
    return yield* open_session(gate, { ...requester, totp_verified: true, event: "signup.passkey" });
  });
