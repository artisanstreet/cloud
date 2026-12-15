insert into editor_vault_devices (machine_id, id, kem, signer)
values (:machine_id, :id, :kem, :signer)
on conflict do nothing
returning id
