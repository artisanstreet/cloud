insert into editor_settings (account_id, key, revision, ciphertext)
values (:account_id, :key, :revision, :ciphertext)
on conflict (account_id, key) do update
set revision = excluded.revision, ciphertext = excluded.ciphertext
where editor_settings.revision = :previous
returning revision
