select id from passwords_devices
where id = :id and profile_id = :profile_id and revoked_at is null
for update
