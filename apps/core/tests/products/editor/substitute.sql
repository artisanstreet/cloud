update editor_credentials set ciphertext = (
  select ciphertext from editor_credentials
  where account_id = :source and engine = :engine and seat = 'primary'
)
where account_id = :target and engine = 'codex' and seat = 'primary'
returning revision
