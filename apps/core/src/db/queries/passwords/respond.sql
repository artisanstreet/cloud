update passwords_exchanges
set response = :response, revoked = :revoked
where id = :id and expires_at > :now::timestamptz and response is null and not revoked
returning id
