create table connection_clients (
  id text primary key,
  name text not null check (name <> ''),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create table connections (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  client_id text not null references connection_clients (id),
  name text not null check (name <> ''),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index connections_account on connections (account_id, created_at);

create table connection_codes (
  code_hash text primary key,
  account_id text not null references accounts (id) on delete cascade,
  client_id text not null references connection_clients (id),
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null
);

create index connection_codes_expiry on connection_codes (expires_at);

create table connection_tokens (
  token_hash text primary key,
  connection_id text not null references connections (id) on delete cascade,
  kind text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null
);

create index connection_tokens_connection on connection_tokens (connection_id);

create index connection_tokens_expiry on connection_tokens (expires_at);
