select c.id, c.account_id
from connection_tokens t
join connections c on c.id = t.connection_id
join accounts a on a.id = c.account_id
where t.token_hash = :token_hash
  and t.kind = 'access'
  and t.expires_at > :now::timestamptz
  and a.deleted_at is null
  and a.disabled_at is null
