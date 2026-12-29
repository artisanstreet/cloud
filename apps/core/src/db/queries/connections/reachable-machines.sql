select id
from machines
where account_id = :account_id and revoked_at is null
order by last_seen_at desc nulls last, created_at desc
