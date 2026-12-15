create table editor_credentials (
  account_id text not null references accounts (id) on delete cascade,
  engine text not null check (engine in ('claude', 'codex', 'opencode', 'antigravity')),
  seat text not null check (seat = 'primary' or (engine in ('claude', 'codex') and seat ~ '^[0-9a-f]{12}$')),
  revision integer not null check (revision > 0),
  ciphertext bytea check (octet_length(ciphertext) between 57 and 262172),
  primary key (account_id, engine, seat)
);
