select editor_vault_id as id from accounts
where id = :account and disabled_at is null and deleted_at is null
for update
