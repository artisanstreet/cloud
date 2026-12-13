update passwords_devices set revoked_at = now()
where id = :id and profile_id = :profile_id and revoked_at is null
  and not exists (select 1 from phone_factors f where f.device_id = passwords_devices.id)
returning id
