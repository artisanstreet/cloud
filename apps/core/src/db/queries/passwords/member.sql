insert into passwords_members (vault_id, profile_id, role)
select :vault_id, p.id, :role from passwords_profiles p
where p.id = :profile_id
on conflict do nothing
returning vault_id
