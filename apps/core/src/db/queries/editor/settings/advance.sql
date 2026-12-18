insert into editor_settings_heads (account_id, revision)
values (:account_id, :count)
on conflict (account_id) do update
set revision = editor_settings_heads.revision + excluded.revision
returning revision
