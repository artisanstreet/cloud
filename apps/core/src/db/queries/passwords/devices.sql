select id, label, created_at, last_seen_at
from passwords_devices
where profile_id = :profile_id and revoked_at is null
order by created_at, id
