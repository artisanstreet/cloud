create table editor_fleet (
  account_id text primary key references accounts (id) on delete cascade,
  revision integer not null check (revision > 0),
  preferences jsonb not null
);
