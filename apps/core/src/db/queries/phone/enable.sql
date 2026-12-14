insert into phone_factors (account_id, device_id, id, kem, signer, recovery_hash)
values (:account, :device, :id, :kem, :signer, :recovery_hash)
on conflict do nothing returning id
