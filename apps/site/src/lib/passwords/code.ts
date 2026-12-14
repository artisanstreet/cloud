import { Effect, Redacted } from "effect";
import { denied, type Entry } from "@artisanstreet/passwords";
import {
  request_code,
  finish_code,
  target_for,
  resolve_target,
} from "@artisanstreet/passwords/codes";
import { receive } from "@artisanstreet/passwords/exchange";
import type { Desk } from "./desk.svelte.ts";

export const retrieve = (desk: Desk, vault: string, entry: Entry, grant: string | null = null) =>
  Effect.gen(function* () {
    const session = desk.current;
    if (!session) return yield* denied("Unlock Passwords first.");
    const remote = desk.platform.api;
    const connection = session.preferences.connection;
    const target = yield* target_for(session.user, vault, entry, grant);
    const { key, site } = yield* resolve_target(
      session,
      target,
      connection?.device ?? "",
      Date.now(),
    );
    const service = desk.platform.device?.codes;
    if (service && (yield* service.has(key))) {
      const value = yield* service.use(key, site ?? entry.fields.title);
      if (desk.current !== session) return yield* denied("Passwords locked.");
      return value;
    }
    if (
      !connection ||
      !session.status?.devices.some(
        (d) => d.id !== connection.device && (d.label === "Android" || d.label === "iPhone"),
      )
    )
      return yield* denied(
        "Open Passwords on the phone where you set up this code. Link the phone and this device to the same account.",
      );
    const page = desk.page;
    const now = Date.now();
    const pending = yield* request_code(remote, session.user, connection.device, target, now);
    const id = pending.exchange.id;
    let received = false;
    desk.code_request = id;
    return yield* Effect.gen(function* () {
      while (
        desk.code_request === id &&
        desk.current === session &&
        desk.page === page &&
        Date.now() < now + 120000
      ) {
        yield* Effect.sleep(1500);
        if (desk.code_request !== id) break;
        const response = yield* receive(remote, pending).pipe(
          Effect.tapError((error) => Effect.sync(() => {
            if (error._tag === "Denied") received = true;
          }))
        );
        if (!response) continue;
        received = true;
        if (desk.current !== session || desk.page !== page || desk.code_request !== id) break;
        yield* desk.refresh();
        if (
          !desk.current ||
          desk.page !== page ||
          desk.code_request !== id ||
          desk.current.preferences.connection?.device !== connection.device
        )
          break;
        yield* resolve_target(desk.current, target, connection.device, Date.now());
        return yield* finish_code(session.user, pending, response, key, Date.now());
      }
      return yield* denied("The verification request ended.");
    }).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          Redacted.value(pending.secret).fill(0);
          if (desk.code_request === id) desk.code_request = null;
          if (!received) yield* remote.decide(connection, id, null).pipe(Effect.ignore);
        }),
      ),
    );
  });
