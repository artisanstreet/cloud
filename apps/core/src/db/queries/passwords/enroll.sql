insert into passwords_devices (id, profile_id, label, credential_hash)
values (:id, :profile_id, :label, :credential_hash)
on conflict do nothing
returning id
