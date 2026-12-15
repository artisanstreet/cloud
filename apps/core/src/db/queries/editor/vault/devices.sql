select d.machine_id, m.label, d.id, d.kem, d.signer, d.enabled, d.revision
from machines m join editor_vault_devices d on d.machine_id = m.id
where m.account_id = :account and m.revoked_at is null
order by m.created_at, m.id
for share of m
