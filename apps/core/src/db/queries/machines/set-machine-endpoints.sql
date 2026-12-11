-- Replace the addresses a machine says it can be reached on directly.
update machines
set endpoints = :endpoints::jsonb, endpoints_at = now()
where id = :id and revoked_at is null
returning endpoints_at
