delete from passkey_requests
where expires_at < :before
returning id
