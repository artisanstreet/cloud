alter table accounts
  add column if not exists plan text not null default 'free'
  check (plan in ('free', 'go', 'pro', 'ultra'));

create table if not exists relay_tickets (
  token_hash text primary key,
  account_id text not null references accounts (id) on delete cascade,
  machine_id text not null references machines (id) on delete cascade,
  role text not null check (role in ('client', 'forge')),
  cnf_pub_x text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_at timestamptz
);
create index if not exists relay_tickets_expiry_idx on relay_tickets (expires_at);

create table if not exists relay_usage_monthly (
  account_id text not null references accounts (id) on delete cascade,
  period text not null,
  bytes_used bigint not null default 0 check (bytes_used >= 0),
  updated_at timestamptz not null default now(),
  primary key (account_id, period)
);

drop table if exists engine_artifact_assignments;
drop table if exists engine_artifacts;
drop table if exists machine_assignments;
drop table if exists provider_connections;
drop table if exists grant_keys;
