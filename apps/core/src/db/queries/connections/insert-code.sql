insert into connection_codes (code_hash, account_id, client_id, redirect_uri, challenge, expires_at)
values (:code_hash, :account_id, :client_id, :redirect_uri, :challenge, :expires_at)
returning code_hash
