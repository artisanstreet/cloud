update connection_tokens t
set expires_at = least(t.expires_at, :retired_at::timestamptz)
where t.token_hash = :token_hash
  and t.kind = 'refresh'
  and t.expires_at > :now::timestamptz
  and exists (
    select 1
    from connections c
    join accounts a on a.id = c.account_id
    where c.id = t.connection_id
      and c.client_id = :client_id
      and a.deleted_at is null
      and a.disabled_at is null
  )
returning t.connection_id
