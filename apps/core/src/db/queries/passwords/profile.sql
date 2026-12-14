select p.id, p.kem, p.signer
from passwords_profiles p join accounts a on p.account_id = a.id
where p.id = :id and a.disabled_at is null and a.deleted_at is null
