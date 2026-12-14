select a.id, (a.totp_enrolled_at is not null) as totp_enabled, d.label
from accounts a
join phone_factors f on f.account_id = a.id
join passwords_devices d on d.id = f.device_id
where a.id = :account and a.deleted_at is null
