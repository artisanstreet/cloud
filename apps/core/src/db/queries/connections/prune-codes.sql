delete from connection_codes
where expires_at < :before::timestamptz
returning code_hash
