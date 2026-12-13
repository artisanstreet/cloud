select v.id, v.owner_id, v.revision, v.stamp
from passwords_vaults v join passwords_members m on m.vault_id = v.id
where m.profile_id = :profile_id
order by v.id
