select revision, stamp, packet from editor_vault_entries
where vault_id = :vault_id and engine = :engine
