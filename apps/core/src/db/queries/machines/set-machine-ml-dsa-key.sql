-- Record a machine's first ML-DSA-65 key and return the one it is held to.
update machines
set ml_dsa_key = coalesce(ml_dsa_key, :ml_dsa_key)
where id = :id and revoked_at is null
returning ml_dsa_key
