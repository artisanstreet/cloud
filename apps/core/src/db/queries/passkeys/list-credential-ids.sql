select credential_id
from passkeys
where account_id = :account_id
order by created_at, id
