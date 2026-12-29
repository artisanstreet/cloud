import prune_signups from "../db/queries/signup/prune.sql";
import prune_phone from "../db/queries/phone/prune.sql";
import prune_links from "../db/queries/passwords/prune-links.sql";
import prune_exchanges from "../db/queries/passwords/prune.sql";
import prune_connection_clients from "../db/queries/connections/prune-clients.sql";
import prune_connection_codes from "../db/queries/connections/prune-codes.sql";
import prune_connection_tokens from "../db/queries/connections/prune-tokens.sql";
import prune_connections from "../db/queries/connections/prune-connections.sql";
import { Effect } from "effect";
import { DbTag, db_run } from "./deps.ts";
import { purge_due_accounts } from "./deletion.ts";
import expire_overdue_logins from "../db/queries/login/expire-overdue-logins.sql";
import expire_overdue_enrollments from "../db/queries/enrollments/expire-overdue-enrollments.sql";
import prune_nonces from "../db/queries/nonces/prune-nonces.sql";
import prune_sessions from "../db/queries/sessions/prune-sessions.sql";
import prune_rate_counters from "../db/queries/rate/prune-rate-counters.sql";
import prune_totp_steps from "../db/queries/totp/prune-totp-steps.sql";
import prune_oauth_flows from "../db/queries/oauth/prune-oauth-flows.sql";
import prune_desktop_grants from "../db/queries/desktop/prune-desktop-grants.sql";
import prune_passkey_requests from "../db/queries/passkeys/prune-requests.sql";
import prune_relay_tickets from "../db/queries/relay/prune-relay-tickets.sql";

export const janitor = (now_ms: number) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = new Date(now_ms).toISOString();
    const day_ago = new Date(now_ms - 24 * 60 * 60 * 1000).toISOString();
    const logins = yield* db_run(() => expire_overdue_logins.run(db, {}));
    const enrollments = yield* db_run(() => expire_overdue_enrollments.run(db, {}));
    const nonces = yield* db_run(() => prune_nonces.run(db, { before: day_ago }));
    const sessions = yield* db_run(() => prune_sessions.run(db, { before: day_ago }));
    const counters = yield* db_run(() => prune_rate_counters.run(db, { before: day_ago }));
    const steps = yield* db_run(() => prune_totp_steps.run(db, { before: day_ago }));
    const oauth_flows = yield* db_run(() => prune_oauth_flows.run(db, { before: day_ago }));
    const desktop_grants = yield* db_run(() => prune_desktop_grants.run(db, { before: day_ago }));
    const relay_tickets = yield* db_run(() => prune_relay_tickets.run(db, { before: day_ago }));
    const passkey_requests = yield* db_run(() => prune_passkey_requests.run(db, { before: now }));
    yield* db_run(() => prune_signups.run(db, { before: now, cutoff: now }));
    yield* db_run(() => prune_phone.run(db, { before: now }));
    yield* db_run(() => prune_links.run(db, { before: now }));
    yield* db_run(() => prune_exchanges.run(db, { before: now }));
    yield* db_run(() => prune_connection_codes.run(db, { before: now }));
    yield* db_run(() => prune_connection_tokens.run(db, { before: now }));
    yield* db_run(() => prune_connections.run(db, {}));
    const month_ago = new Date(now_ms - 30 * 24 * 60 * 60 * 1000).toISOString();
    yield* db_run(() => prune_connection_clients.run(db, { before: month_ago }));
    const { purged } = yield* purge_due_accounts(now);
    return {
      expired_logins: logins.length,
      expired_enrollments: enrollments.length,
      pruned_nonces: nonces.length,
      pruned_sessions: sessions.length,
      pruned_counters: counters.length,
      pruned_totp_steps: steps.length,
      pruned_oauth_flows: oauth_flows.length,
      pruned_desktop_grants: desktop_grants.length,
      pruned_passkey_requests: passkey_requests.length,
      pruned_relay_tickets: relay_tickets.length,
      purged_accounts: purged,
    };
  });
