select t.account_id, a.plan, a.plan_extensions
from relay_tickets t
join accounts a on a.id = t.account_id
where t.machine_id = :machine_id
  and t.role = 'client'
  and t.cnf_pub_x = :cnf_pub_x
  and t.redeemed_at is not null
  and t.redeemed_at > :since
limit 1
