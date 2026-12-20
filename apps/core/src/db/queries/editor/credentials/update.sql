update editor_credentials
set revision = revision + 1, ciphertext = :ciphertext, renewer = null, renewal_until = null
where account_id = :account_id and engine = :engine and seat = :seat and revision = :previous
returning revision
