create table passwords_deletions (
  id text primary key,
  owner_id text not null references passwords_profiles (id) on delete cascade,
  revision integer not null check (revision > 0),
  stamp text not null,
  signature text not null
);

create index passwords_deletions_owner on passwords_deletions (owner_id);
