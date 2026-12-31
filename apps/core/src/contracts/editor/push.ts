import { Schema } from "effect";
import { Base64url } from "../v1.ts";

const endpoint = Schema.String.pipe(
  Schema.maxLength(4096),
  Schema.filter((address) => {
    if (!URL.canParse(address)) return false;
    const url = new URL(address);
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname.length < 2
    )
      return false;
    return (
      (url.hostname === "fcm.googleapis.com" && /^\/(?:fcm\/send|wp)\//.test(url.pathname)) ||
      (url.hostname === "updates.push.services.mozilla.com" &&
        url.pathname.startsWith("/wpush/")) ||
      url.hostname === "web.push.apple.com" ||
      /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
    );
  }),
);

export const Apple = Schema.TaggedStruct("Apple", {
  token: Schema.String.pipe(Schema.pattern(/^(?:[a-f0-9]{2}){16,128}$/)),
  environment: Schema.Literal("sandbox", "production"),
});

export const Web = Schema.TaggedStruct("Web", {
  endpoint,
  auth: Base64url.pipe(Schema.length(22)),
  p256dh: Base64url.pipe(Schema.length(87)),
});

export const Device = Schema.Union(Apple, Web);
export const Disable = Schema.TaggedStruct("Disable", {});
export const Registration = Schema.Union(Apple, Web, Disable);
export const Providers = Schema.Struct({
  apple: Schema.Boolean,
  web_key: Schema.NullOr(Base64url.pipe(Schema.length(87))),
});
export const Alert = Schema.Struct({
  kind: Schema.Literal("Question", "Finished", "Failed", "Interrupted", "Refused"),
  thread: Schema.String.pipe(Schema.pattern(/^[a-zA-Z0-9_.-]{1,128}$/)),
});
export const Check = Schema.Struct({});
export const Status = Schema.Struct({ enabled: Schema.Boolean });
export const Accepted = Schema.Struct({ accepted: Schema.Literal(true) });
