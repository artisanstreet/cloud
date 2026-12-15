update editor_vault_devices d set enabled = :enabled, revision = revision + 1
from machines m where m.id = d.machine_id and m.account_id = :account
  and m.revoked_at is null and d.id = :id and d.revision = :revision
returning d.id
