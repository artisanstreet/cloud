update passwords_devices set revoked_at = now()
where id = :id and profile_id = :profile_id and revoked_at is null
returning id
