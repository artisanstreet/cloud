select id, totp_enrolled_at, deleted_at, legacy_email,
  exists(select 1 from phone_factors f where f.account_id = accounts.id) as phone_enrolled
from accounts
where email = :email
