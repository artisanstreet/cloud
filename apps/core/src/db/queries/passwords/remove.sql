with erased as (
  delete from passwords_vaults
  where id = :id and owner_id = :profile_id and stamp = :stamp and revision = :revision
  returning id, owner_id, revision, stamp
)
insert into passwords_deletions (id, owner_id, revision, stamp, signature)
select id, owner_id, revision, stamp, :signature from erased
returning id
