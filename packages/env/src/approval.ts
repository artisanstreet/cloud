import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Effect } from "effect";
import { denied, Unavailable } from "@artisanstreet/passwords";
import { receive } from "@artisanstreet/passwords/exchange";
import { introduce, challenge, match_code, deliver } from "@artisanstreet/passwords/handoff";
import { request_link } from "@artisanstreet/passwords/provision";
import type { Approve } from "./workspace.ts";
import { open_link } from "./process.ts";

const failed = () =>
  new Unavailable({
    message:
      "Couldn’t open the approval in the agent client. Run pnpm exec artisan-passwords init --manual in a private terminal.",
  });

export const approval =
  (client: McpServer): Approve =>
  (host, application) =>
    Effect.gen(function* () {
      const server = client.server;
      const available = server.getClientCapabilities()?.elicitation;
      if (!available?.url || !available.form) {
        if (!(yield* open_link(request_link(host.site, application))))
          return yield* Effect.fail(failed());
        return Effect.void;
      }
      const pending = yield* introduce(host.remote, application);
      const id = pending.exchange.id;
      const decision = yield* Effect.tryPromise({
        try: (signal) =>
          server.elicitInput(
            {
              mode: "url",
              elicitationId: id,
              url: host.site + "/passwords#request=" + id,
              message:
                "Open Artisan Passwords to review this project. No environment values are sent to the conversation.",
            },
            { signal, timeout: 300000 },
          ),
        catch: failed,
      });
      if (decision.action !== "accept")
        return yield* denied("Opening Artisan Passwords was canceled.");
      const notify = server.createElicitationCompletionNotifier(id);
      const complete = Effect.tryPromise({ try: () => notify(), catch: failed }).pipe(
        Effect.ignore,
      );
      return yield* Effect.gen(function* () {
        const deadline = Date.now() + 300000;
        while (Date.now() < deadline) {
          const reply = yield* receive(host.remote, pending);
          if (!reply) {
            yield* Effect.sleep(1200);
            continue;
          }
          const pair = yield* challenge(pending, reply);
          const choice = yield* Effect.tryPromise({
            try: (signal) =>
              server.elicitInput(
                {
                  mode: "form",
                  message:
                    "Confirm only if the Passwords window you just opened shows " +
                    match_code(pair) +
                    ". This lets that window review the project’s variables.",
                  requestedSchema: {
                    type: "object",
                    properties: {
                      matches: {
                        type: "boolean",
                        title: "The numbers match in my Passwords window",
                        default: false,
                      },
                    },
                    required: ["matches"],
                  },
                },
                { signal, timeout: Math.max(1, deadline - Date.now()) },
              ),
            catch: failed,
          });
          const matches = choice.action === "accept" && choice.content?.matches === true;
          yield* deliver(host.remote, pair, application, matches);
          if (!matches) return yield* denied("Project setup canceled. No variables were released.");
          return complete;
        }
        return yield* denied("The project approval expired. Start again from your agent.");
      }).pipe(Effect.onError(() => complete));
    });
