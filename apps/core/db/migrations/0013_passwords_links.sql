create table passwords_links (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  label text not null,
  expires_at timestamptz not null
);

create index passwords_links_expiry on passwords_links (expires_at);
