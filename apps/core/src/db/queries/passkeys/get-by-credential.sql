select p.id, p.account_id, p.public_key, p.sign_count, a.passkey_handle
from passkeys p
join accounts a on a.id = p.account_id
where p.credential_id = :credential_id
