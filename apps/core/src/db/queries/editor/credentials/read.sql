select ciphertext from editor_credentials
where account_id = :account_id and engine = :engine and seat = :seat and revision = :revision
  and ciphertext is not null
