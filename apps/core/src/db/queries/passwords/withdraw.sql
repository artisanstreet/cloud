delete from passwords_releases
where vault_id = :vault_id and revision <> :revision
