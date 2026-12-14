create table passwords_releases (
  id text primary key,
  vault_id text not null references passwords_vaults (id) on delete cascade,
  revision integer not null,
  expires_at timestamptz not null,
  envelope text not null,
  last_used_at timestamptz,
  uses integer not null default 0
);

create index passwords_releases_vault on passwords_releases (vault_id);
