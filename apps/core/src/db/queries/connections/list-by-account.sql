select id, name, created_at, last_used_at
from connections
where account_id = :account_id
order by created_at desc, id
