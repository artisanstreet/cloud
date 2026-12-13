select v.packet
from passwords_vaults v join passwords_members m on m.vault_id = v.id
where m.profile_id = :profile_id and v.id = :id
