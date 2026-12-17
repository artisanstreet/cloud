alter table accounts add column passkey_handle text unique;

create table passkeys (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  credential_id text not null unique,
  public_key bytea not null,
  sign_count bigint not null check (sign_count >= 0),
  name text not null check (name <> ''),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index passkeys_account on passkeys (account_id, created_at);

create table passkey_requests (
  id text primary key,
  account_id text references accounts (id) on delete cascade,
  challenge text not null,
  expires_at timestamptz not null
);

create index passkey_requests_expiry on passkey_requests (expires_at);
