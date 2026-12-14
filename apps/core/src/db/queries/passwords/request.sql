select id, recipient, intent, credential_hash
from passwords_exchanges
where id = :id and expires_at > :now::timestamptz and response is null and not revoked
