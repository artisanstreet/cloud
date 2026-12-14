select id from passwords_exchanges
where recipient = :recipient and expires_at > :now::timestamptz
  and response is null and not revoked
order by expires_at asc
limit 10
