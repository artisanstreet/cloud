import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Effect } from "effect";
import { z } from "zod";
import { type Failure, Unavailable } from "@artisanstreet/passwords";
import { arguments_of } from "./arguments.ts";
import { request, result } from "./browser.ts";
import { workspace } from "./workspace.ts";
import { approval } from "./approval.ts";

const project = {
  project: z.string().max(120).optional(),
  environment: z.string().max(120).optional(),
};
const tools = {
  setup_passwords: {
    description:
      "Set up Artisan Passwords in the current project. Stage .env for approval or read only the names from a template. Ask the user to fill missing values in Passwords. Never ask for their values in chat. Write a value-free project manifest and generate env types. Offer to connect dev and start scripts. Leave the source file in place.",
    inputSchema: {
      ...project,
      variables: z
        .array(z.string().regex(/^[A-Za-z_][A-Za-z_0-9]{0,119}$/))
        .min(1)
        .max(128)
        .optional(),
      scripts: z
        .array(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/))
        .max(8)
        .optional(),
      file: z
        .string()
        .regex(/^\.env(?:\.[a-zA-Z0-9_-]+)*$/)
        .optional(),
    },
  },
  refresh_password_types: {
    description:
      "Update the current project's typed env declarations from approved variables without printing their values.",
    inputSchema: project,
  },
  passwords_status: {
    description:
      "Check which project and environment are selected and whether a local grant exists.",
    inputSchema: project,
  },
};

const run = (task: Effect.Effect<string, Failure>, signal: AbortSignal) =>
  Effect.runPromise(
    task.pipe(
      Effect.match({
        onSuccess: (text) => ({ content: [{ type: "text" as const, text }] }),
        onFailure: (error) => ({
          content: [{ type: "text" as const, text: error.message }],
          isError: true,
        }),
      }),
    ),
    { signal },
  );

const command = (
  server: McpServer,
  verb: "init" | "types" | "status",
  input: {
    project?: string | undefined;
    environment?: string | undefined;
    file?: string | undefined;
    scripts?: string[] | undefined;
    variables?: string[] | undefined;
  },
) =>
  Effect.gen(function* () {
    const argv: string[] = [verb, "--agent=Artisan MCP"];
    if (input.project) argv.push("--project=" + input.project);
    if (input.environment) argv.push("--environment=" + input.environment);
    if (input.variables) argv.push("--only=" + input.variables.join(","));
    if (input.scripts) argv.push("--scripts=" + (input.scripts.join(",") || "none"));
    if (input.file) argv.push("--file=" + input.file);
    const args = yield* arguments_of(argv);
    const messages: string[] = [];
    yield* workspace(args, (message) => messages.push(message), approval(server));
    if (verb === "init")
      messages.push(
        "Run connected package scripts as usual. Use artisan-passwords run -- <command> for other commands. Import env from @artisanstreet/env for typed variables.",
      );
    return messages.join("\n");
  });

export const serve = Effect.gen(function* () {
  const server = new McpServer({ name: "artisan-passwords", version: "0.1.0" });
  server.registerTool("setup_passwords", tools.setup_passwords, (input, extra) =>
    run(command(server, "init", input), extra.signal),
  );
  server.registerTool("refresh_password_types", tools.refresh_password_types, (input, extra) =>
    run(command(server, "types", input), extra.signal),
  );
  server.registerTool("passwords_status", tools.passwords_status, (input, extra) =>
    run(command(server, "status", input), extra.signal),
  );
  server.registerTool(
    "request_browser_fill",
    {
      description:
        "Ask Artisan Passwords to fill a login on the active Chrome tab. Check browser_result first, then request a verification code only for that same sign-in, site and thread within five minutes. Returns a request reference.",
      inputSchema: {
        site: z.string().url(),
        agent: z.string().min(1).max(120),
        thread: z.string().min(1).max(120),
        action: z.enum(["login", "factor"]),
      },
    },
    (input, extra) => run(request(input), extra.signal),
  );
  server.registerTool(
    "browser_result",
    {
      description:
        "Check a browser request for a completion receipt. While waiting, poll again before requesting another login or verification code. No secret is returned.",
      inputSchema: { request: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) },
    },
    (input, extra) => run(result(input.request), extra.signal),
  );
  yield* Effect.tryPromise({
    try: () => server.connect(new StdioServerTransport()),
    catch: () => new Unavailable({ message: "Unable to start the Passwords MCP server." }),
  });
});
