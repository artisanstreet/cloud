select id from machines
where id = :machine_id and account_id = :account and revoked_at is null
for share
