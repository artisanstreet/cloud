delete from relay_tickets
where expires_at < :before
returning token_hash
