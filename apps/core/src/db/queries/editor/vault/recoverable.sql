insert into editor_vault_recovery (vault_id, id, kem, signer)
values (:vault_id, :id, :kem, :signer)
on conflict (vault_id) do update
set id = excluded.id, kem = excluded.kem, signer = excluded.signer
returning id
