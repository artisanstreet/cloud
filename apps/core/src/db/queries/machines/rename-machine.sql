update machines
set label = :label
where id = :id and account_id = :account_id and revoked_at is null
returning label
