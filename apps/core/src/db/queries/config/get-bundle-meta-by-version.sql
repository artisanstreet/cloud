-- Fetch one bundle's scalar metadata by account + version without reading the manifest blob.
select id, version, content_hash, r2_key, created_at, canonical
from config_bundles
where account_id = :account_id and version = :version
