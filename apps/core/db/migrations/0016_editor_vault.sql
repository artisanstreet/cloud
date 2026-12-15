alter table accounts add column editor_vault_id text not null unique default gen_random_uuid()::text;

create table editor_vault_devices (
  machine_id text primary key references machines (id) on delete cascade,
  id text not null unique,
  kem text not null,
  signer text not null,
  enabled boolean not null default true,
  revision integer not null default 1 check (revision > 0)
);

create table editor_vault_recovery (
  vault_id text primary key references accounts (editor_vault_id) on delete cascade,
  id text not null unique,
  kem text not null,
  signer text not null
);

create table editor_vault_entries (
  vault_id text not null references accounts (editor_vault_id) on delete cascade,
  engine text not null,
  revision integer not null check (revision > 0),
  stamp text not null,
  packet text not null,
  primary key (vault_id, engine)
);

create table editor_vault_history (
  vault_id text not null,
  engine text not null,
  revision integer not null,
  action text not null check (action in ('save', 'grant', 'remove')),
  author text not null,
  created_at timestamptz not null default now(),
  primary key (vault_id, engine, revision),
  foreign key (vault_id, engine) references editor_vault_entries (vault_id, engine) on delete cascade
);
