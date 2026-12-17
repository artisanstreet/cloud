-- Mark bundles stored in canonical snake-case JSON so conditional 304 checks
-- can trust persisted content_hash without reading or re-hashing manifest blobs.
alter table config_bundles
  add column if not exists canonical boolean not null default false;

update config_bundles
set canonical = true
where not canonical and manifest ? 'mcp_servers';
