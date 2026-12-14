select response, revoked from passwords_exchanges
where id = :id and credential_hash = :credential_hash and expires_at > :now::timestamptz
