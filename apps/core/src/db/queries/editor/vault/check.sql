with actor as (select :subject::text as subject, :id::text as profile)
select a.editor_vault_id as vault_id, me.enabled, p.id as owner_id, r.id as recovery_id,
  (select string_agg(d.id || ':' || d.revision::text || ':' || octet_length(m.label)::text || ':' || m.label, ',' order by m.created_at, m.id)
   from machines m join editor_vault_devices d on d.machine_id = m.id
   where m.account_id = a.id and m.revoked_at is null) as devices,
  (select string_agg(e.engine || ':' || e.revision::text, ',' order by e.engine)
   from editor_vault_entries e where e.vault_id = a.editor_vault_id) as entries
from accounts a cross join actor
left join machines self on self.account_id = a.id and self.id = actor.subject and self.revoked_at is null
left join editor_vault_devices me on me.machine_id = self.id and me.id = actor.profile
left join passwords_profiles p on p.account_id = a.id
left join passwords_devices client on client.profile_id = p.id and client.id = actor.subject
  and client.revoked_at is null and p.id = actor.profile
left join editor_vault_recovery r on r.vault_id = a.editor_vault_id
where a.id = :account and a.disabled_at is null and a.deleted_at is null
  and case when :passwords::boolean then client.id is not null else me.id is not null end
