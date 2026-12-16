delete from passkey_requests
where id = :id
  and account_id = :account_id
  and expires_at > :now
returning challenge
