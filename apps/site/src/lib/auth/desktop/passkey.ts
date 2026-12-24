import { Base64url32, PasskeyAssertion, PasskeyAttestation, PasskeyRegisterOptionsResp } from "@artisanstreet/core-client";
import { Effect, Option, Schema } from "effect";
import { create_passkey, use_passkey } from "../passkeys.ts";
import { Port } from "./handoff.ts";

const fields = {
  state: Base64url32,
  port: Port,
  challenge: Base64url32,
  rp_id: Schema.Literal("artisan.st"),
};

export const Request = Schema.TaggedUnion({
  Sign: fields,
  Create: {
    ...fields,
    user: PasskeyRegisterOptionsResp.fields.user,
    exclude: PasskeyRegisterOptionsResp.fields.exclude,
  },
});

export type Request = typeof Request.Type;
export const Answer = Schema.TaggedUnion({
  Signed: { state: Base64url32, credential: PasskeyAssertion },
  Created: { state: Base64url32, credential: PasskeyAttestation },
  Dismissed: { state: Base64url32 },
});

export type Answer = typeof Answer.Type;

const request = Schema.StringFromBase64Url.pipe(Schema.decodeTo(Schema.fromJsonString(Request)));
const answer = Schema.StringFromBase64Url.pipe(Schema.decodeTo(Schema.fromJsonString(Answer)));

export const request_of = (hash: string) =>
  Option.some(hash).pipe(
    Option.filter((hash) => hash.length <= 131072 && hash.startsWith("#")),
    Option.flatMap((hash) => Schema.decodeUnknownOption(request)(hash.slice(1))),
  );

export const answer_url = (port: number, value: Answer) =>
  Schema.encodeEffect(answer)(value).pipe(
    Effect.map((encoded) => "http://127.0.0.1:" + port + "/passkey/return#" + encoded),
  );

export const perform = (task: Request) =>
  Request.guards.Sign(task)
    ? use_passkey(task).pipe(
        Effect.map((credential) => Answer.cases.Signed.make({ state: task.state, credential })),
      )
    : create_passkey({ ...task, rp_name: "Artisan" }).pipe(
        Effect.map((credential) => Answer.cases.Created.make({ state: task.state, credential })),
      );
