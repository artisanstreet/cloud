select s.id, s.account_id, s.token_hash,
  s.totp_verified_at, s.expires_at, s.revoked_at,
  a.email, a.display_name, a.avatar_url, a.plan, a.plan_extensions, a.totp_enrolled_at,
  a.deleted_at, a.disabled_at,
  exists(select 1 from phone_factors f where f.account_id = a.id) as phone_enrolled
from sessions s
join accounts a on a.id = s.account_id
where s.token_hash = any(:token_hashes::text[])
