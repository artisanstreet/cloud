alter table accounts drop constraint if exists accounts_plan_check;

alter table accounts add column if not exists plan_extensions text[] not null default '{}';

update accounts set plan = 'infinite' where plan in ('go', 'pro', 'ultra');

alter table accounts
  add constraint accounts_plan_check
  check (plan in ('free', 'plus', 'infinite', 'staff'));

alter table accounts drop constraint if exists accounts_plan_extensions_check;

alter table accounts
  add constraint accounts_plan_extensions_check
  check (plan_extensions <@ array['adr'] and (plan = 'plus') = (cardinality(plan_extensions) > 0));
