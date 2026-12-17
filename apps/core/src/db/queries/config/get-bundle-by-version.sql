-- Fetch one bundle by account + version (manifest download for sync).
select id, version, content_hash, r2_key, manifest, created_at, canonical
from config_bundles
where account_id = :account_id and version = :version
