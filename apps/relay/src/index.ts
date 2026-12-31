import { route_id, upgrade_fleet } from "./fleet.ts";
import { constant_time_equal } from "./crypto.ts";
import { MachineRoom, type RelayWorkerEnv } from "./machine-room.ts";

export { MachineRoom };

const room_stub = (env: RelayWorkerEnv, account: string, machine: string) => {
  const id = env.MACHINE_ROOM.idFromName(`${account}/${machine}`);
  return env.MACHINE_ROOM.get(id);
};

const browser_origins_of = (raw: string | undefined): ReadonlySet<string> =>
  new Set((raw ?? "").split(/[\s,]+/).filter((origin) => origin.length > 0));

const internal_calls: ReadonlyMap<string, string> = new Map([
  ["DELETE kick", "kick"],
  ["POST mcp", "mcp"],
]);

const with_cors = (request: Request, response: Response, allowed: ReadonlySet<string>): Response => {
  const origin = request.headers.get("origin");
  if (!origin || !allowed.has(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-credentials", "true");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
};

const internal_call = (method: string, parts: ReadonlyArray<string>) =>
  parts.length === 4 && parts[0] === "internal" ? internal_calls.get(`${method} ${parts[1]}`) : undefined;

export default {
  async fetch(request: Request, env: RelayWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const browser_origins = browser_origins_of(env.RELAY_BROWSER_ORIGINS);
    const parts = url.pathname.split("/").filter(Boolean);

    if (request.method === "OPTIONS") {
      const res = new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type",
        },
      });
      return with_cors(request, res, browser_origins);
    }

    if (request.method === "GET" && url.pathname === "/v1/health") {
      return Response.json({ ok: true, service: "artisan-relay", v: 2 });
    }

    if (request.method === "GET" && parts.length === 3 && parts[0] === "v1" && parts[1] === "fleet") {
      const account = parts[2] ?? "";
      if (!route_id.test(account)) return Response.json({ error: "invalid route" }, { status: 400 });
      const origin = request.headers.get("origin");
      if (origin && !browser_origins.has(origin)) return Response.json({ error: "forbidden origin" }, { status: 403 });
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return Response.json({ error: "upgrade required" }, { status: 426 });
      }
      return upgrade_fleet((machine) => {
        const url = new URL("https://room.internal/ws");
        url.searchParams.set("account", account);
        url.searchParams.set("machine", machine);
        return room_stub(env, account, machine).fetch(url, { headers: { upgrade: "websocket" } });
      });
    }

    if (request.method === "GET" && parts.length === 4 && parts[0] === "v1" && parts[1] === "route") {
      const account = parts[2] ?? "";
      const machine = parts[3] ?? "";
      if (!route_id.test(account) || !route_id.test(machine)) {
        return Response.json({ error: "invalid route" }, { status: 400 });
      }
      const origin = request.headers.get("origin");
      if (origin && !browser_origins.has(origin)) {
        return Response.json({ error: "forbidden origin" }, { status: 403 });
      }
      const stub = room_stub(env, account, machine);
      const forward = new URL(request.url);
      forward.pathname = "/ws";
      forward.searchParams.set("account", account);
      forward.searchParams.set("machine", machine);
      return stub.fetch(new Request(forward, request));
    }

    const internal = internal_call(request.method, parts);
    if (internal !== undefined) {
      const expected = (env.RELAY_INTERNAL_TOKEN ?? "").trim();
      const actual = request.headers.get("x-relay-internal-token") ?? "";
      if (!expected || !constant_time_equal(actual, expected)) {
        return Response.json({ error: "not found" }, { status: 404 });
      }
      const account = parts[2] ?? "";
      const machine = parts[3] ?? "";
      if (!route_id.test(account) || !route_id.test(machine)) {
        return Response.json({ error: "invalid route" }, { status: 400 });
      }
      const stub = room_stub(env, account, machine);
      return stub.fetch(`https://room.internal/internal/${internal}`, { method: request.method, body: request.body });
    }

    return Response.json({ error: "not found" }, { status: 404 });
  },
};
