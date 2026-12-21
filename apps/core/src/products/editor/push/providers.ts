import { buildPushPayload as build_push_payload } from "@block65/webcrypto-web-push";
import { Effect, Match, Schema } from "effect";
import { importPKCS8 as import_pkcs8, SignJWT as SignJwt } from "jose";
import type * as C from "../../../contracts/editor/push.ts";
import { sha256_hex } from "../../../crypto.ts";
import { unavailable } from "../../../errors.ts";
import { AppConfigTag } from "../../../services/deps.ts";

type Device = typeof C.Device.Type;
type Alert = typeof C.Alert.Type;
type Apple = { team: string; id: string; pem: string };
type Web = { subject: string; publicKey: string; privateKey: string };

export const providers = Effect.gen(function* () {
  const { env } = yield* AppConfigTag;
  const team = env.APPLE_TEAM_ID?.trim();
  const id = env.EDITOR_APNS_KEY_ID?.trim();
  const pem = env.EDITOR_APNS_PRIVATE_KEY?.trim().replaceAll("\\n", "\n");
  const public_key = env.EDITOR_VAPID_PUBLIC_KEY?.trim();
  const private_key = env.EDITOR_VAPID_PRIVATE_KEY?.trim();
  const subject = env.EDITOR_VAPID_SUBJECT?.trim();
  const apple: Apple | null = team && id && pem ? { team, id, pem } : null;
  const web: Web | null =
    public_key && private_key && subject
      ? { publicKey: public_key, privateKey: private_key, subject }
      : null;
  return { apple, web };
});

const text = Match.type<Alert["kind"]>().pipe(
  Match.when("Question", () => "An agent needs your answer."),
  Match.when("Finished", () => "An agent finished working."),
  Match.when("Failed", () => "An agent ran into an error."),
  Match.when("Interrupted", () => "A run was interrupted."),
  Match.when("Refused", () => "An agent declined to continue."),
  Match.exhaustive,
);

interface Certificate {
  readonly identity: string;
  readonly issued: number;
  readonly token: Promise<string>;
}

let certificate: Certificate | undefined;
const sign = ({ team, id, pem }: Apple, now: number) => {
  const identity = sha256_hex(JSON.stringify([team, id, pem]));
  const issued = Math.floor(now / 1000);
  if (
    certificate &&
    certificate.identity === identity &&
    issued >= certificate.issued &&
    issued - certificate.issued < 2700
  ) {
    return certificate.token;
  }
  const token = import_pkcs8(pem, "ES256").then((key) =>
    new SignJwt({})
      .setProtectedHeader({ alg: "ES256", kid: id })
      .setIssuer(team)
      .setIssuedAt(issued)
      .sign(key),
  );
  certificate = { identity, issued, token };
  token.catch(() => {
    if (certificate?.token === token) certificate = undefined;
  });
  return token;
};

const delivery_error = () => unavailable("notification provider unavailable");
const post = (url: string, init: RequestInit) =>
  Effect.tryPromise({
    try: (signal) => fetch(url, { ...init, redirect: "error", signal }),
    catch: delivery_error,
  });

const apple_error = Schema.Struct({ reason: Schema.String });

export const send = Effect.fn("editor.notify")(function* (
  device: Device,
  machine_id: string,
  alert: Alert,
) {
  const { apple, web } = yield* providers;
  const { now } = yield* AppConfigTag;
  const tag = machine_id + "|" + alert.thread;
  const topic = sha256_hex(tag);
  const title = "Artisan Editor";
  const body = text(alert.kind);
  const response = yield* Match.value(device).pipe(
    Match.tag("Apple", ({ token, environment }) =>
      Effect.gen(function* () {
        if (!apple) return yield* Effect.fail(delivery_error());
        const provider = yield* Effect.tryPromise({
          try: () => sign(apple, now()),
          catch: delivery_error,
        });
        const host =
          environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
        return yield* post("https://" + host + "/3/device/" + token, {
          method: "POST",
          headers: {
            authorization: "bearer " + provider,
            "apns-topic": "com.artisanstreet.editor",
            "apns-push-type": "alert",
            "apns-expiration": String(Math.floor(now() / 1000) + 3600),
            "apns-collapse-id": topic,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            aps: { alert: { title, body }, sound: "default", "thread-id": topic },
            artisan: tag,
          }),
        });
      }),
    ),
    Match.tag("Web", ({ endpoint, auth, p256dh }) =>
      Effect.gen(function* () {
        if (!web) return yield* Effect.fail(delivery_error());
        const request = yield* Effect.tryPromise({
          try: () =>
            build_push_payload(
              {
                data: { title, body, tag },
                options: { ttl: 3600, urgency: "high", topic: topic.slice(0, 32) },
              },
              { endpoint, expirationTime: null, keys: { auth, p256dh } },
              web,
            ),
          catch: delivery_error,
        });
        return yield* post(endpoint, request);
      }),
    ),
    Match.exhaustive,
  );
  const result = yield* Effect.tryPromise({ try: () => response.text(), catch: delivery_error });
  if (response.ok) return "sent" as const;
  if (response.status === 410 || (device._tag === "Web" && response.status === 404))
    return "retire" as const;
  if (device._tag === "Apple" && response.status === 400) {
    const { reason } = yield* Schema.decode(Schema.parseJson(apple_error))(result).pipe(
      Effect.mapError(delivery_error),
    );
    if (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic")
      return "retire" as const;
  }
  return yield* Effect.fail(delivery_error());
});
