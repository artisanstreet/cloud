insert into passwords_exchanges (id, recipient, credential_hash, intent, expires_at)
values (:id, :recipient, :credential_hash, :intent, :expires_at)
on conflict do nothing
returning id
