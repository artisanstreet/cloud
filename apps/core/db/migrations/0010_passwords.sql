create table passwords_profiles (
  id text primary key,
  account_id text not null unique references accounts (id) on delete cascade,
  kem text not null,
  signer text not null
);

create table passwords_devices (
  id text primary key,
  profile_id text not null references passwords_profiles (id) on delete cascade,
  label text not null,
  credential_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index passwords_devices_profile on passwords_devices (profile_id);

create table passwords_vaults (
  id text primary key,
  owner_id text not null references passwords_profiles (id) on delete cascade,
  revision integer not null check (revision > 0),
  epoch integer not null check (epoch > 0),
  certificate_hash text not null,
  stamp text not null,
  packet text not null
);

create index passwords_vaults_owner on passwords_vaults (owner_id);

create table passwords_members (
  vault_id text not null references passwords_vaults (id) on delete cascade,
  profile_id text not null references passwords_profiles (id) on delete cascade,
  role text not null check (role in ('Owner', 'Editor', 'Viewer')),
  primary key (vault_id, profile_id)
);

create index passwords_members_profile on passwords_members (profile_id);

create table passwords_exchanges (
  id text primary key,
  recipient text not null,
  credential_hash text not null,
  intent text not null,
  expires_at timestamptz not null,
  response text,
  revoked boolean not null default false
);

create index passwords_exchanges_expiry on passwords_exchanges (expires_at);
