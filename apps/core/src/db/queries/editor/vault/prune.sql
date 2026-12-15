delete from editor_vault_history
where vault_id = :vault_id and engine = :engine and revision <= :cutoff
returning revision
