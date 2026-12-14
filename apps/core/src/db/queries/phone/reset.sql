delete from phone_factors
where account_id = :account and recovery_hash = :hash
returning device_id
