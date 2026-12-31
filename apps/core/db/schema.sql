create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists accounts (
  id text primary key,
  email text not null unique,
  display_name text not null default '',
  username text,
  phone text,
  avatar_url text,
  plan text not null default 'free',
  plan_extensions text[] not null default '{}',
  totp_secret_enc bytea,
  totp_pending_secret_enc bytea,
  totp_enrolled_at timestamptz,
  created_at timestamptz not null default now(),
  deletion_requested_at timestamptz,
  passkey_handle text unique,
  legacy_email boolean not null default false,
  disabled_at timestamptz,
  deleted_at timestamptz,
  check (email <> ''),
  constraint accounts_plan_check check (plan in ('free', 'plus', 'infinite', 'staff')),
  constraint accounts_plan_extensions_check
    check (plan_extensions <@ array['adr'] and (plan = 'plus') = (cardinality(plan_extensions) > 0))
);

create unique index if not exists accounts_username_unique on accounts (username);

create table if not exists sign_in_methods (
  account_id text not null references accounts (id) on delete cascade,
  kind text not null check (kind in ('email', 'google', 'github')),
  subject text not null,
  created_at timestamptz not null default now(),
  primary key (account_id, kind),
  unique (kind, subject),
  check (subject <> '')
);

create table if not exists oauth_flows (
  id text primary key,
  provider text not null check (provider in ('google', 'github')),
  intent text not null check (intent in ('sign_in', 'link')),
  account_id text references accounts (id) on delete cascade,
  state_hash text not null unique,
  flow_secret_hash text not null,
  verifier_enc bytea not null,
  redirect_uri text not null,
  status text not null default 'started'
    check (status in ('started', 'exchanged', 'awaiting_second_factor', 'signup_pending', 'completed')),
  subject text,
  email text,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (intent = 'sign_in' or account_id is not null)
);
create index if not exists oauth_flows_expiry_idx on oauth_flows (expires_at);

create table if not exists desktop_grants (
  code_hash text primary key,
  challenge text not null,
  account_id text not null references accounts (id) on delete cascade,
  totp_verified boolean not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_at timestamptz
);
create index if not exists desktop_grants_expiry_idx on desktop_grants (expires_at);

create table if not exists login_requests (
  id text primary key,
  email text not null,
  request_secret_hash text not null,
  email_token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'email_approved', 'completed', 'expired')),
  totp_required boolean not null default false,
  requester_ip text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  email_approved_at timestamptz,
  completed_at timestamptz
);
create index if not exists login_requests_email_idx on login_requests (email, created_at desc);

create table if not exists sessions (
  id text primary key,
  account_id text not null references accounts (id),
  token_hash text not null unique,
  device_name text not null default '',
  ip text,
  user_agent text,
  country_code text,
  last_seen_at timestamptz,
  totp_verified_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index if not exists sessions_account_idx on sessions (account_id, created_at desc);

create table if not exists recovery_codes (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  code_hash text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists recovery_codes_account_idx on recovery_codes (account_id);

create table if not exists totp_used_steps (
  account_id text not null references accounts (id) on delete cascade,
  step bigint not null,
  created_at timestamptz not null default now(),
  primary key (account_id, step)
);

create table if not exists enrollments (
  id text primary key,
  public_key_x text not null,
  label text not null default '',
  code_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'claimed', 'confirmed', 'expired', 'voided')),
  account_id text references accounts (id),
  email text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  confirmed_at timestamptz,
  machine_id text
);

create table if not exists machines (
  id text primary key,
  account_id text not null references accounts (id),
  public_key_x text not null,
  ml_dsa_key text,
  label text not null default '',
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  endpoints jsonb not null default '[]'::jsonb,
  endpoints_at timestamptz
);
create index if not exists machines_account_idx on machines (account_id);
create unique index if not exists machines_account_key_idx on machines (account_id, public_key_x);

create table if not exists machine_nonces (
  subject text not null,
  nonce text not null,
  created_at timestamptz not null default now(),
  primary key (subject, nonce)
);

create table if not exists rate_counters (
  key text not null,
  bucket_start timestamptz not null,
  count integer not null default 0,
  primary key (key, bucket_start)
);

create table if not exists relay_tickets (
  token_hash text primary key,
  account_id text not null references accounts (id) on delete cascade,
  machine_id text not null references machines (id) on delete cascade,
  role text not null check (role in ('client', 'forge')),
  cnf_pub_x text not null,
  cnf_ml_dsa_hash text,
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

create table editor_fleet (
  account_id text primary key references accounts (id) on delete cascade,
  revision integer not null check (revision > 0),
  preferences jsonb not null
);
create table if not exists config_bundles (
  id text primary key,
  account_id text not null references accounts (id),
  version integer not null,
  content_hash text not null,
  r2_key text not null,
  manifest jsonb not null,
  canonical boolean not null default false,
  created_at timestamptz not null default now(),
  unique (account_id, version),
  unique (account_id, content_hash)
);

create table if not exists machine_config_state (
  machine_id text not null references machines (id) on delete cascade,
  bundle_id text not null references config_bundles (id),
  status text not null default 'applied'
    check (status in ('applied', 'failed')),
  detail text not null default '',
  applied_at timestamptz not null default now(),
  primary key (machine_id)
);

create table if not exists activity_events (
  id text primary key,
  account_id text not null references accounts (id),
  machine_id text references machines (id),
  kind text not null,
  detail jsonb not null default '{}',
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists activity_account_idx on activity_events (account_id, created_at desc);

create table if not exists deletion_requests (
  account_id text primary key references accounts (id),
  status text not null default 'pending'
    check (status in ('pending', 'cancelled', 'done')),
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null,
  completed_at timestamptz
);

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

create index passwords_exchanges_pending on passwords_exchanges (recipient, expires_at)
where response is null and not revoked;

create table passwords_links (
  id text primary key,
  account_id text not null references accounts (id) on delete cascade,
  label text not null,
  expires_at timestamptz not null
);

create index passwords_links_expiry on passwords_links (expires_at);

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

create table passwords_deletions (
  id text primary key,
  owner_id text not null references passwords_profiles (id) on delete cascade,
  revision integer not null check (revision > 0),
  stamp text not null,
  signature text not null
);

create index passwords_deletions_owner on passwords_deletions (owner_id);

create table editor_credentials (
  account_id text not null references accounts (id) on delete cascade,
  engine text not null check (engine in ('claude', 'codex', 'opencode', 'antigravity')),
  seat text not null check (seat = 'primary' or (engine in ('claude', 'codex') and seat ~ '^[0-9a-f]{12}$')),
  revision integer not null check (revision > 0),
  ciphertext bytea check (octet_length(ciphertext) between 57 and 262172),
  renewer text,
  renewal_until timestamptz,
  primary key (account_id, engine, seat),
  constraint editor_credentials_renewal check ((renewer is null) = (renewal_until is null))
);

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

create table if not exists signup_codes (
  id text primary key,
  email text not null,
  secret bytea not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null
);

create index if not exists signup_codes_expiry on signup_codes (expires_at);

create table if not exists signup_requests (
  id text primary key,
  email text not null,
  display_name text not null,
  user_handle text not null,
  challenge text not null,
  expires_at timestamptz not null
);

create index if not exists signup_requests_expiry on signup_requests (expires_at);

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

create table if not exists editor_push_subscriptions (
  session_id text primary key references sessions (id) on delete cascade,
  destination_hash text not null unique,
  subscription bytea not null,
  updated_at timestamptz not null default now()
);
