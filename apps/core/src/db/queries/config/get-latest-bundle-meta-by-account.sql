-- Latest bundle scalar metadata of an account without reading the manifest blob.
select id, version, content_hash, r2_key, created_at, canonical
from config_bundles
where account_id = :account_id
order by version desc
limit 1
