with retired (plan, bytes_used) as (
  values ('free', 1), ('go', 2), ('pro', 3), ('ultra', 4)
), created as (
  insert into accounts (id, email, plan)
  select plan, plan || '@example.invalid', plan from retired
  returning id
)
insert into relay_usage_monthly (account_id, period, bytes_used)
select created.id, '2026-12', retired.bytes_used
from created
join retired on retired.plan = created.id
