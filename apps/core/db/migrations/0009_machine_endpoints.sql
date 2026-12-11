alter table machines
  add column if not exists endpoints jsonb not null default '[]'::jsonb,
  add column if not exists endpoints_at timestamptz;
