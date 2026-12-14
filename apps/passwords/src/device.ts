import { Effect, Schema } from "effect";
import { CodeValue } from "@artisanstreet/passwords/codes";
import { seed_bytes, type Login, Unavailable, decode, invalid } from "@artisanstreet/passwords";
import type { Transport } from "@artisanstreet/passwords/api";
import type { Device } from "../../site/src/lib/passwords/platform.ts";

interface Port {
  postMessage(value: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
}
declare global {
  interface Window {
    ArtisanPasswords?: Port;
    webkit?: {
      messageHandlers?: { artisanPasswords?: { postMessage: (body: string) => Promise<string> } };
    };
  }
}

const failure = () =>
  new Unavailable({
    message: "The device didn’t complete the request. Try again.",
  });
const receipt = Schema.Struct({ id: Schema.String, result: Schema.Unknown });
const response = Schema.Struct({ status: Schema.Number, body: Schema.String });
const context = Schema.Struct({
  test: Schema.Boolean,
  application: Schema.optional(
    Schema.Struct({
      name: Schema.String,
      package: Schema.String,
      certificate: Schema.String,
      action: Schema.Literals(["login", "factor"]),
    }),
  ),
});

const android = window.ArtisanPasswords;
const apple = window.webkit?.messageHandlers?.artisanPasswords;
const pending = new Map<string, (result: unknown) => void>();
const dispatch = (text: string) => {
  const packet = Schema.decodeUnknownOption(Schema.fromJsonString(receipt))(text);
  if (packet._tag === "Some") pending.get(packet.value.id)?.(packet.value.result);
};
if (android) android.onmessage = (event) => dispatch(event.data);

const call = <S extends Schema.ConstraintDecoder<unknown>>(
  action: string,
  schema: S,
  payload: Record<string, unknown> = {},
) =>
  Effect.gen(function* () {
    const value = yield* Effect.callback<unknown, Unavailable>((resume) => {
      const id = crypto.randomUUID();
      const clean = () => {
        pending.delete(id);
        clearTimeout(timer);
      };
      const done = (result: unknown) => {
        clean();
        if (result !== null) return resume(Effect.succeed(result));
        const error = action.startsWith("code-") ? new Unavailable({ message: "Phone verification didn’t finish. Try again on the phone where you saved the key." }) : failure();
        resume(Effect.fail(error));
      };
      const timer = setTimeout(() => done(null), action === "fetch" ? 40000 : 180000);
      pending.set(id, done);
      const message = JSON.stringify({ id, action, payload });
      if (android) android.postMessage(message);
      else if (apple) void apple.postMessage(message).then(dispatch, () => done(null));
      else done(null);
      return Effect.sync(clean);
    });
    return yield* decode(schema, value, "The device returned an unreadable response.");
  });
const simple = (name: string, data?: Record<string, unknown>) =>
  Effect.asVoid(call(name, Schema.Boolean, data));
export const native_fetch: Transport = (url, init) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { status, body } = yield* call("fetch", response, {
        path: new URL(url).pathname,
        method: init.method,
        authorization: new Headers(init.headers).get("authorization") ?? "",
        body: init.body ?? "",
      });
      return new Response(body, { status, headers: { "Content-Type": "application/json" } });
    }),
    init.signal ? { signal: init.signal } : undefined,
  );

export const device: Device | null =
  android || apple
    ? {
        label: android ? "Android" : "iPhone",
        theme: (dark) => simple("theme", { dark }),
        context: call("context", context),
        ...(android
          ? {
              codes: {
                has: (key) => call("code-has", Schema.Boolean, { ...key }),
                create: (key, site, otp) =>
                  Effect.gen(function* () {
                    const raw = seed_bytes(otp);
                    const secret = Schema.encodeSync(Schema.Uint8ArrayFromBase64)(raw);
                    raw.fill(0);
                    return yield* call("code-create", CodeValue, {
                      ...key,
                      site,
                      algorithm: otp.algorithm,
                      secret,
                    });
                  }),
                use: (key, site, remote=false) => call("code-use", CodeValue, { ...key, site, remote }),
                remove: (key) => simple("code-remove", { ...key }),
                clear: simple("code-clear"),
              },
            }
          : {}),
        factor: {
          store: (value) => Effect.asVoid(call("factor-store", Schema.String, { value })),
          unlock: (disabling) => call("factor-sign", Schema.String, { disabling }),
          remove: simple("factor-remove"),
        },
        biometric: {
          supported: call("supported", Schema.Boolean),
          enrolled: call("enrolled", Schema.Boolean),
          store: (value) => Effect.asVoid(call("store", Schema.String, { value })),
          unlock: call("unlock", Schema.String),
          remove: simple("remove"),
        },
        link: (url) => simple("link", { url }),
        copy: (value) => simple("copy", { value }),
        download: (name, file) =>
          Effect.gen(function* () {
            if (file.size > 64000000) return yield* invalid("Choose a smaller backup.");
            const buffer = yield* Effect.tryPromise({
              try: () => file.arrayBuffer(),
              catch: failure,
            });
            yield* simple("save", {
              name,
              data: Schema.encodeSync(Schema.Uint8ArrayFromBase64)(new Uint8Array(buffer)),
            });
          }),
        autofill: simple("autofill"),
        cancel: simple("cancel"),
        fill: (login: Login, code: string | null) =>
          code
            ? simple("fill", { code })
            : simple("fill", { username: login.username, password: login.password }),
      }
    : null;
