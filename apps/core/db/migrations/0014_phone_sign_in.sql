create table phone_factors (
  account_id text primary key references accounts (id) on delete cascade,
  device_id text not null unique references passwords_devices (id),
  id text not null unique,
  kem text not null,
  signer text not null,
  recovery_hash text not null,
  enrolled_at timestamptz not null default now()
);

create table phone_challenges (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  device_id text not null references passwords_devices (id) on delete cascade,
  factor_id text,
  action text not null check (action in ('enable','disable','email','google','github')),
  binding text unique,
  recovery_hash text,
  requester text not null,
  country text,
  expires_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending','approved','declined','consumed')),
  check ((action = 'enable') = (recovery_hash is not null)),
  check ((action = 'enable') = (factor_id is null)),
  check ((action in ('email','google','github')) = (binding is not null))
);

create index phone_challenges_device on phone_challenges (device_id, expires_at) where state = 'pending';
create index phone_challenges_expiry on phone_challenges (expires_at);
create index phone_challenges_account on phone_challenges (account_id);
