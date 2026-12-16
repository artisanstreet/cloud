delete from passkey_requests
where id = :id
  and account_id is null
  and expires_at > :now
returning challenge
