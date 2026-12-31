import { Data, Effect, Option } from "effect";
import { encode } from "uqr";
import { CoreApi } from "@artisanstreet/core-client";
import { create_passkey } from "../auth/passkeys.ts";
import type { Enrollment, Kind, Snapshot } from "./model.ts";

export const load_snapshot = Effect.gen(function* () {
  const api = yield* CoreApi;
  const snapshot: Snapshot = yield* Effect.all(
    {
      me: api.me,
      quota: api.relay_quota,
      methods: api.sign_in_methods,
      passkeys: api.passkeys.pipe(Effect.map((list) => list.passkeys)),
      sessions: api.sessions.pipe(Effect.map((list) => list.sessions)),
      machines: api.machines.pipe(Effect.map((list) => list.machines)),
      connections: api.connections.pipe(Effect.map((list) => list.connections)),
      deletion: api.deletion_status,
    },
    { concurrency: "unbounded" },
  );
  return snapshot;
});

export const start_enrollment = Effect.gen(function* () {
  const api = yield* CoreApi;
  const started = yield* api.enroll_totp;
  const enrollment: Enrollment = {
    otpauth_url: started.otpauth_url,
    recovery_codes: started.recovery_codes,
    qr: encode(started.otpauth_url, { border: 0 }).data,
  };
  return enrollment;
});

const code_of = (raw: string): Option.Option<string> =>
  Option.some(raw.trim()).pipe(Option.filter((code) => code !== ""));

export const confirm_enrollment = (code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.verify_totp(code.trim());
  });

export const turn_off_totp = (code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.disable_totp(code.trim());
  });

export const remove_method = (kind: Kind, code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.remove_sign_in(kind, code_of(code));
  });

export const enable_email = Effect.gen(function* () {
  const api = yield* CoreApi;
  yield* api.enable_email_sign_in;
});

export class PasskeyUnavailable extends Data.TaggedError("PasskeyUnavailable")<{
  readonly cause: unknown;
}> {}

const step_up = (code: string) =>
  Option.match(code_of(code), {
    onNone: () => ({}),
    onSome: (totp_code) => ({ totp_code }),
  });

export const add_passkey = (name: string, code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    const options = yield* api.add_passkey_options(step_up(code));
    const credential = yield* create_passkey(options).pipe(
      Effect.mapError((cause) => new PasskeyUnavailable({ cause })),
    );
    yield* api.add_passkey(options.request_id, name.trim(), credential);
  });

export const remove_passkey = (id: string, code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.remove_passkey(id, step_up(code));
  });

export const request_deletion = (code: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.request_deletion(code_of(code));
  });

export const cancel_deletion = Effect.gen(function* () {
  const api = yield* CoreApi;
  yield* api.cancel_deletion;
});

export const sign_out_everywhere = Effect.gen(function* () {
  const api = yield* CoreApi;
  yield* api.revoke_all_sessions;
});

export const revoke_session = (session_id: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.revoke_session(session_id);
  });

export const rename_computer = (machine_id: string, name: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.rename_machine(machine_id, name.trim());
  });

export const remove_computer = (machine_id: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.revoke_machine(machine_id);
  });

export const disconnect_app = (id: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.revoke_connection(id);
  });

export const sign_out = Effect.gen(function* () {
  const api = yield* CoreApi;
  yield* api.revoke_current_session;
});

export const sign_in_url = (path: string) => `/auth?${new URLSearchParams({ return_to: path })}`;

export const open_sign_in = (path: string) =>
  Effect.sync(() => window.location.assign(sign_in_url(path)));
