update connection_clients
set approved_at = coalesce(approved_at, :now::timestamptz)
where id = :id
returning id
