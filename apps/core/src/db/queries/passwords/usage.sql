select r.id, r.last_used_at, r.uses
from passwords_releases r join passwords_vaults v on v.id = r.vault_id
where v.owner_id = :profile_id
