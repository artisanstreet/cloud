delete from passkeys
where id = :id and account_id = :account_id
returning id, name
