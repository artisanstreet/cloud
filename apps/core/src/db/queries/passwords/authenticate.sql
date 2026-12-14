update passwords_devices d set last_seen_at = now()
from passwords_profiles p join accounts a on a.id = p.account_id
where d.profile_id = p.id and d.credential_hash = :credential_hash
  and d.revoked_at is null and a.disabled_at is null and a.deleted_at is null
returning d.id, d.profile_id, p.account_id
