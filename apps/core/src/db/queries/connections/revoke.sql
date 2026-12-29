delete from connections
where id = :id and account_id = :account_id
returning id, name
