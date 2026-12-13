update passwords_devices set revoked_at = now()
where id = :device and revoked_at is null
returning id
