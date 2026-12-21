import {
  CoreApi,
  type PasskeyAssertion,
  type PasskeyAttestation,
  type PasskeyOptionsResp,
  type PasskeyRegisterOptionsResp,
} from "@artisanstreet/core-client";
import { Data, Effect, Schema } from "effect";

export class PasskeyPromptFailed extends Data.TaggedError("PasskeyPromptFailed")<{
  readonly cause: unknown;
}> {}
export class MissingPasskey extends Data.TaggedError("MissingPasskey") {}

const decode = Schema.decodeEffect(Schema.Uint8ArrayFromBase64Url);
const bytes = (value: string) => decode(value).pipe(Effect.map((value) => Uint8Array.from(value)));
const encode = Schema.encodeEffect(Schema.Uint8ArrayFromBase64Url);
const encoded = (value: ArrayBuffer) => encode(new Uint8Array(value));

export const creation_options = (options: Pick<PasskeyRegisterOptionsResp, "rp_id" | "rp_name" | "user" | "challenge" | "exclude">) =>
  Effect.gen(function* () {
    const challenge = yield* bytes(options.challenge);
    const id = yield* bytes(options.user.id);
    const excludeCredentials = yield* Effect.forEach(options.exclude, (value) =>
      bytes(value).pipe(
        Effect.map((id): PublicKeyCredentialDescriptor => ({ type: "public-key", id })),
      ),
    );
    return {
      challenge,
      rp: { id: options.rp_id, name: options.rp_name },
      user: { id, name: options.user.name, displayName: options.user.display_name },
      excludeCredentials,
      pubKeyCredParams: [-7, -8, -257].map((alg): PublicKeyCredentialParameters => ({
        type: "public-key",
        alg,
      })),
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      attestation: "none",
    } satisfies PublicKeyCredentialCreationOptions;
  });

export const create_passkey = (options: Pick<PasskeyRegisterOptionsResp, "rp_id" | "rp_name" | "user" | "challenge" | "exclude">) =>
  Effect.gen(function* () {
    const publicKey = yield* creation_options(options);
    const key = yield* Effect.tryPromise({
      try: (signal) => navigator.credentials.create({ publicKey, signal }),
      catch: (cause) => new PasskeyPromptFailed({ cause }),
    });
    if (
      !(key instanceof PublicKeyCredential) ||
      !(key.response instanceof AuthenticatorAttestationResponse)
    ) {
      return yield* Effect.fail(new MissingPasskey());
    }
    return {
      id: yield* encoded(key.rawId),
      client_data_json: yield* encoded(key.response.clientDataJSON),
      attestation_object: yield* encoded(key.response.attestationObject),
    } satisfies PasskeyAttestation;
  });

export const use_passkey = (options: Pick<PasskeyOptionsResp, "rp_id" | "challenge">) =>
  Effect.gen(function* () {
    const challenge = yield* bytes(options.challenge);
    const key = yield* Effect.tryPromise({
      try: (signal) =>
        navigator.credentials.get({
          signal,
          publicKey: { challenge, rpId: options.rp_id, userVerification: "required" },
        }),
      catch: (cause) => new PasskeyPromptFailed({ cause }),
    });
    if (
      !(key instanceof PublicKeyCredential) ||
      !(key.response instanceof AuthenticatorAssertionResponse) ||
      !key.response.userHandle
    )
      return yield* Effect.fail(new MissingPasskey());
    return {
      id: yield* encoded(key.rawId),
      client_data_json: yield* encoded(key.response.clientDataJSON),
      authenticator_data: yield* encoded(key.response.authenticatorData),
      signature: yield* encoded(key.response.signature),
      user_handle: yield* encoded(key.response.userHandle),
    } satisfies PasskeyAssertion;
  });

export const sign_in_with_passkey = Effect.gen(function* () {
  const api = yield* CoreApi;
  const options = yield* api.passkey_options;
  const key = yield* use_passkey(options);
  return yield* api.finish_passkey(options.request_id, key);
});
