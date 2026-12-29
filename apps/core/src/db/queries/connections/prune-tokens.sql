delete from connection_tokens
where expires_at < :before::timestamptz
returning token_hash
