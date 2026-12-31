delete from connection_clients k
where k.approved_at is null
  and k.created_at < :before::timestamptz
returning id
