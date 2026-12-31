delete from connection_codes c
where c.code_hash = :code_hash
  and c.client_id = :client_id
  and c.redirect_uri = :redirect_uri
  and c.challenge = :challenge
  and c.expires_at > :now::timestamptz
  and exists (
    select 1 from accounts a
    where a.id = c.account_id and a.deleted_at is null and a.disabled_at is null
  )
returning c.account_id
