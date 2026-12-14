insert into passwords_vaults (id, owner_id, revision, epoch, certificate_hash, stamp, packet)
values (:id, :owner_id, :revision, :epoch, :certificate_hash, :stamp, :packet)
on conflict do nothing
returning id
