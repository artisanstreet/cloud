select id
from machines
where account_id = :account_id and revoked_at is null
