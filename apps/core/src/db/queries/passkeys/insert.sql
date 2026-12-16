insert into passkeys (id, account_id, credential_id, public_key, sign_count, name)
values (:id, :account_id, :credential_id, :public_key, :sign_count, :name)
on conflict (credential_id) do nothing
returning id, name, created_at, last_used_at
