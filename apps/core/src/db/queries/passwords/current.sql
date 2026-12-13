select v.epoch, v.revision, v.owner_id, v.certificate_hash, v.stamp, m.role
from passwords_vaults v join passwords_members m on m.vault_id = v.id
where m.profile_id = :profile_id and v.id = :id
for update of v, m
