create table if not exists editor_push_subscriptions (
  session_id text primary key references sessions (id) on delete cascade,
  destination_hash text not null unique,
  subscription bytea not null,
  updated_at timestamptz not null default now()
);
