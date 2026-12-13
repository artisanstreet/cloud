select c.id, c.device_id, c.action, c.requester, c.country, c.expires_at, c.recovery_hash, c.factor_id, a.email
from phone_challenges c
join accounts a on a.id = c.account_id
left join phone_factors f on f.account_id = c.account_id
where c.device_id = :device and c.account_id = :account and c.state = 'pending'
  and c.expires_at > :now::timestamptz
  and c.factor_id is not distinct from f.id
order by c.expires_at asc, c.id
limit 1
