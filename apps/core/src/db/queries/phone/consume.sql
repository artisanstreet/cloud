update phone_challenges c
set state = 'consumed'
from phone_factors f join passwords_devices d on d.id = f.device_id
where c.id = :id and c.account_id = :account and c.binding = :binding
  and c.factor_id = f.id and c.account_id = f.account_id and c.device_id = f.device_id
  and d.revoked_at is null and c.state = 'approved' and c.expires_at > :now::timestamptz
returning c.id
