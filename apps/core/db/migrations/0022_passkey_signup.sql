create table signup_codes (
  id text primary key,
  email text not null,
  secret bytea not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null
);

create index signup_codes_expiry on signup_codes (expires_at);

create table signup_requests (
  id text primary key,
  email text not null,
  display_name text not null,
  user_handle text not null,
  challenge text not null,
  expires_at timestamptz not null
);

create index signup_requests_expiry on signup_requests (expires_at);
