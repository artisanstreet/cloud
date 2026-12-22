select a.id, a.plan, a.plan_extensions, u.bytes_used
from accounts a
join relay_usage_monthly u on u.account_id = a.id
order by a.id
