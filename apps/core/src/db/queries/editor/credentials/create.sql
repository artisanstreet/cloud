insert into editor_credentials (account_id, engine, seat, revision, ciphertext)
values (:account_id, :engine, :seat, 1, :ciphertext)
on conflict (account_id, engine, seat) do nothing
returning revision
