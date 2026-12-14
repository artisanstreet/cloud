update passwords_vaults
set revision = :revision, epoch = :epoch, certificate_hash = :certificate_hash, stamp = :stamp, packet = :packet
where id = :id and owner_id = :owner_id and stamp = :previous
returning id
