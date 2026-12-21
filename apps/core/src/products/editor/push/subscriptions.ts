import { Effect, Match, Schema, pipe } from "effect";
import * as C from "../../../contracts/editor/push.ts";
import {
  base64url_decode,
  base64url_encode,
  decrypt_with_key,
  encrypt_with_key,
  sha256_hex,
} from "../../../crypto.ts";
import { bad_request, internal, unauthorized, unavailable } from "../../../errors.ts";
import type { SessionPrincipal } from "../../../services/auth.ts";
import { AppConfigTag, DbTag, TxTag, db_run } from "../../../services/deps.ts";
import type { MachinePrincipal } from "../../../services/machines.ts";
import { check_budget } from "../../../services/ratelimit.ts";
import { authorized } from "../machine.ts";
import { providers, send } from "./providers.ts";
import register_device from "../../../db/queries/editor/push/register.sql";
import remove from "../../../db/queries/editor/push/remove.sql";
import retire from "../../../db/queries/editor/push/retire.sql";
import move from "../../../db/queries/editor/push/move.sql";
import enabled from "../../../db/queries/editor/push/enabled.sql";
import destinations from "../../../db/queries/editor/push/destinations.sql";

const purpose = (session_id: string) => "artisan:editor:push:v1:" + session_id;
const invalid = () => bad_request("invalid notification destination");
const storage_error = () => internal("notification subscription unavailable");
const disabled = () => unavailable("notification provider not configured");

const destination = Effect.fn("editor.push.destination")(function* (device: typeof C.Device.Type) {
  const { apple, web } = yield* providers;
  return yield* Match.value(device).pipe(
    Match.tag("Apple", ({ token, environment }) =>
      apple ? Effect.succeed(sha256_hex(environment + ":" + token)) : Effect.fail(disabled()),
    ),
    Match.tag("Web", ({ endpoint, auth, p256dh }) =>
      Effect.gen(function* () {
        if (!web) return yield* Effect.fail(disabled());
        const key = yield* Effect.try({
          try: () => ({ secret: base64url_decode(auth), point: base64url_decode(p256dh) }),
          catch: invalid,
        });
        if (base64url_encode(key.point) !== p256dh || base64url_encode(key.secret) !== auth)
          return yield* Effect.fail(invalid());
        yield* Effect.tryPromise({
          try: () =>
            crypto.subtle.importKey(
              "raw",
              new Uint8Array(key.point),
              { name: "ECDH", namedCurve: "P-256" },
              false,
              [],
            ),
          catch: invalid,
        });
        return sha256_hex(endpoint);
      }),
    ),
    Match.exhaustive,
  );
});

export const register = Effect.fn("editor.push.register")(function* (
  { session_id, account_id }: SessionPrincipal,
  device: typeof C.Registration.Type,
) {
  const { master_key, now } = yield* AppConfigTag;
  if (device._tag === "Disable") {
    const { db } = yield* DbTag;
    yield* db_run(() => remove.run(db, { session_id }));
    return;
  }
  yield* check_budget("editor-push-register:" + session_id, 60, 30, now());
  const destination_hash = yield* destination(device);
  const subscription = yield* Effect.try({
    try: () =>
      encrypt_with_key(
        master_key.raw,
        new TextEncoder().encode(JSON.stringify(device)),
        purpose(session_id),
      ),
    catch: storage_error,
  });
  const tx = yield* TxTag;
  yield* tx.transaction(
    Effect.gen(function* () {
      const { db } = yield* DbTag;
      yield* db_run(() => move.run(db, { session_id, destination_hash }));
      const saved = yield* db_run(() =>
        register_device.run(db, {
          session_id,
          account_id,
          destination_hash,
          subscription,
          now: new Date(now()).toISOString(),
        }),
      );
      if (!saved) return yield* Effect.fail(unauthorized());
    }),
  );
});

const deliver = Effect.fn("editor.push.deliver")(function* (
  { session_id, subscription }: { session_id: string; subscription: Uint8Array },
  machine_id: string,
  alert: typeof C.Alert.Type,
) {
  const { master_key } = yield* AppConfigTag;
  const data = yield* Effect.try({
    try: () =>
      new TextDecoder().decode(
        decrypt_with_key(master_key.raw, new Uint8Array(subscription), purpose(session_id)),
      ),
    catch: storage_error,
  });
  const device = yield* Schema.decode(Schema.parseJson(C.Device))(data).pipe(
    Effect.mapError(storage_error),
  );
  const result = yield* pipe(
    send(device, machine_id, alert),
    Effect.timeoutFail({
      duration: "8 seconds",
      onTimeout: () => unavailable("notification provider timed out"),
    }),
  );
  if (result === "retire") {
    const { db } = yield* DbTag;
    yield* db_run(() => retire.run(db, { session_id, subscription }));
  }
});

export const status = Effect.fn("editor.push.status")(function* (principal: MachinePrincipal) {
  const { now } = yield* AppConfigTag;
  const { apple, web } = yield* providers;
  const { account_id } = principal;
  yield* check_budget("editor-push-status:" + account_id, 60, 240, now());
  return yield* authorized(
    principal,
    Effect.gen(function* () {
      if (!apple && !web) return { enabled: false };
      const { db } = yield* DbTag;
      return yield* db_run(() =>
        enabled.run(db, { account_id, now: new Date(now()).toISOString() }),
      );
    }),
  );
});

export const notify = Effect.fn("editor.push.notify")(function* (
  principal: MachinePrincipal,
  alert: typeof C.Alert.Type,
) {
  const { account_id, machine_id } = principal;
  const { now } = yield* AppConfigTag;
  yield* check_budget("editor-push:" + account_id, 60, 180, now());
  const devices = yield* authorized(
    principal,
    Effect.gen(function* () {
      const { db } = yield* DbTag;
      return yield* db_run(() =>
        destinations.run(db, { account_id, now: new Date(now()).toISOString() }),
      );
    }),
  );
  const results = yield* Effect.forEach(
    devices,
    (row) => deliver(row, machine_id, alert).pipe(Effect.either),
    { concurrency: 4 },
  );
  const failures = results.filter((result) => result._tag === "Left");
  if (failures.length > 0) {
    yield* Effect.logWarning("Editor notification delivery failed", {
      machine_id,
      failed: failures.length,
      recipients: results.length,
    });
    if (failures.length === results.length)
      return yield* Effect.fail(unavailable("notification providers unavailable"));
  }
});
