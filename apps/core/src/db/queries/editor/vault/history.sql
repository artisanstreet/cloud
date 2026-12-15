select engine, revision, action, author, created_at from editor_vault_history
where vault_id = :vault_id order by created_at desc, engine, revision desc limit 30
