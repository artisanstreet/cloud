select c.id, c.device_id, c.action, c.requester, c.country, c.expires_at, c.recovery_hash, c.factor_id, a.email
from phone_challenges c
join accounts a on a.id = c.account_id
join passwords_devices d on d.id = c.device_id
where c.id = :id and c.account_id = :account and c.device_id = :device
  and c.state = 'pending' and c.expires_at > :now::timestamptz and d.revoked_at is null
for update of c, d
