insert into editor_vault_history (vault_id, engine, revision, action, author)
values (:vault_id, :engine, :revision, :action, :author)
returning revision
