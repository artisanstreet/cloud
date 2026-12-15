insert into editor_vault_entries (vault_id, engine, revision, stamp, packet)
values (:vault_id, :engine, :revision, :stamp, :packet)
on conflict (vault_id, engine) do update
set revision = excluded.revision, stamp = excluded.stamp, packet = excluded.packet
where editor_vault_entries.revision + 1 = excluded.revision
returning vault_id
