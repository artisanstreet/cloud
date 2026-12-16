insert into passkey_requests (id, account_id, challenge, expires_at)
values (:id, :account_id, :challenge, :expires_at)
returning id
