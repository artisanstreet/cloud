import { Context, Data, Effect, Layer, Match, Schema } from "effect";
import type { RelayFetcher } from "./relay.ts";

const ANSWER_TIMEOUT = "60 seconds";

export type McpDelivery = Data.TaggedEnum<{
  Answered: { readonly reply: unknown };
  Offline: {};
  Outdated: {};
  OverQuota: {};
  Lost: { readonly reason: string };
}>;
export const McpDelivery = Data.taggedEnum<McpDelivery>();

export interface McpMessage {
  readonly account_id: string;
  readonly machine_id: string;
  readonly connection: string;
  readonly message: unknown;
}

export interface RelayMcpClient {
  readonly deliver: (message: McpMessage) => Effect.Effect<McpDelivery>;
}

export class RelayMcpTag extends Context.Tag("RelayMcp")<RelayMcpTag, RelayMcpClient>() {}

export const relay_mcp_noop = Layer.succeed(RelayMcpTag, {
  deliver: () => Effect.succeed(McpDelivery.Offline()),
});

const Answer = Schema.Struct({ reply: Schema.Unknown });

const delivery_of = (response: Response) =>
  Match.value(response.status).pipe(
    Match.when(200, () =>
      Effect.tryPromise(() => response.json() as Promise<unknown>).pipe(
        Effect.flatMap(Schema.decodeUnknown(Answer)),
        Effect.map(({ reply }) => McpDelivery.Answered({ reply })),
      ),
    ),
    Match.when(503, () => Effect.succeed(McpDelivery.Offline())),
    Match.when(501, () => Effect.succeed(McpDelivery.Outdated())),
    Match.when(429, () => Effect.succeed(McpDelivery.OverQuota())),
    Match.orElse((status) => Effect.succeed(McpDelivery.Lost({ reason: `status ${status}` }))),
  );

export const relay_mcp_fetcher = (fetcher: RelayFetcher, origin: string, internal_token: string) =>
  Layer.succeed(RelayMcpTag, {
    deliver: ({ account_id, machine_id, connection, message }: McpMessage) =>
      Effect.tryPromise((signal) =>
        fetcher.fetch(
          `${origin.replace(/\/+$/, "")}/internal/mcp/${encodeURIComponent(account_id)}/${encodeURIComponent(machine_id)}`,
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-relay-internal-token": internal_token },
            body: JSON.stringify({ connection, message }),
            signal,
          },
        ),
      ).pipe(
        Effect.flatMap(delivery_of),
        Effect.timeoutTo({
          duration: ANSWER_TIMEOUT,
          onSuccess: (delivery) => delivery,
          onTimeout: () => McpDelivery.Lost({ reason: "timed out" }),
        }),
        Effect.catchAll((error) => Effect.succeed(McpDelivery.Lost({ reason: error._tag }))),
      ),
  });
