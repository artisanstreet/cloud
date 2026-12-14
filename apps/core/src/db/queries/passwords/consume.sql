delete from passwords_exchanges
where id = :id and credential_hash = :credential_hash and (response is not null or revoked)
returning id
