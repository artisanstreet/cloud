insert into passwords_releases (id, vault_id, revision, expires_at, envelope)
values (:id, :vault_id, :revision, :expires_at::timestamptz, :envelope)
on conflict (id) do update set
  revision = excluded.revision,
  expires_at = excluded.expires_at,
  envelope = excluded.envelope
where passwords_releases.vault_id = excluded.vault_id
returning id
