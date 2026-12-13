create index passwords_exchanges_pending on passwords_exchanges (recipient, expires_at)
where response is null and not revoked;
