insert into connection_tokens (token_hash, connection_id, kind, expires_at)
values (:token_hash, :connection_id, :kind, :expires_at)
returning token_hash
