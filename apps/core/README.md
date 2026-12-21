# ast-core

AST account authority: sign-in by email link, Google, GitHub or passkey
(TOTP optional), Forge machine enrollment into accounts, opaque one-time
Relay tickets with monthly transfer quotas, engine credential and account
settings sync for enrolled computers, versioned Editor MCP/skill
configuration (content hashes, R2 manifests, applied revisions), activity
log, and account deletion lifecycle.

- Spec: `docs/contracts.md` (normative for Relay/Rust integration).
- Machine-readable: `contracts/v1.openapi.json`.
- Decisions/ops: `docs/decisions.md`, `docs/deployment.md`.
- Stack: TypeScript 7.1 beta + Effect + Reylo (all SQL in `.sql` files),
  Cloudflare Workers, PostgreSQL via Hyperdrive, R2 assets.

## Quick start (local, no Cloudflare account needed)

```sh
pnpm install --frozen-lockfile
cp .env.example .env        # points at the local Docker Postgres below
# docker: ast-core-dev-pg on 127.0.0.1:55432 (Postgres 18)
pnpm run db:setup            # applies db/migrations/*.sql (transactional + locked)
pnpm run typecheck           # tsrs --noEmit --runExternalCode (Reylo content mappers, live PG types)
pnpm run test                # vp test, real PGlite DB per test file, behavioral tests
pnpm run contracts:check     # emitted OpenAPI matches the runtime schemas
pnpm run contracts:emit      # regenerate contracts/v1.openapi.json
pnpm run dev             # vp dev (worker) on :8787
pnpm run build           # vp build -> dist/
pnpm exec wrangler deploy --dry-run   # Workers config check (needs wrangler login only for real deploy)
```

## Layout

- `docs/contracts.md` — normative wire contract (Relay/Rust build against it)
- `contracts/v1.openapi.json` — generated from the runtime route registry
- `db/` — `schema.sql`, `migrations/*.sql`, `migrate-helpers/*.sql` (all SQL)
- `src/contracts/` — Effect Schema authority + OpenAPI builder + registry
- `src/services/` — shared: auth, sessions, machines, relay tickets, activity, deletion
- `src/products/editor/` — Editor product: config, engine credentials, settings
- `src/products/passwords/` — Passwords product: devices, vaults, exchanges
- `src/http.ts` — central router composing product routers
- `tests/` — behavioral tests (no mirrors of constants)

Env (see `.env.example`): `DATABASE_URL` (optional; defaults to PGlite file),
`CORE_MASTER_KEY` (base64url 32B; dev default only when `CORE_ENV=dev`),
`CORE_JWT_ISSUER`, `MAIL_PROVIDER=log`, `CORE_ENV=dev`,
`CORE_PASSKEY_RP_ID` (optional; defaults to the public site's hostname, or
`localhost`), `CORE_PASSKEY_ORIGINS` (optional, comma-separated; defaults to
`https://<rp id>` plus the site and Editor origins under that domain).
