create table editor_settings_heads (
  account_id text primary key references accounts (id) on delete cascade,
  revision integer not null check (revision > 0)
);

create table editor_settings (
  account_id text not null references accounts (id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z0-9_-]{43}$'),
  revision integer not null check (revision > 0),
  ciphertext bytea check (octet_length(ciphertext) between 57 and 2097208),
  primary key (account_id, key)
);

create unique index editor_settings_revision on editor_settings (account_id, revision);
