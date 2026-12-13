delete from passwords_vaults
where id = :id and owner_id = :profile_id and stamp = :stamp
returning id
