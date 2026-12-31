update connections
set last_used_at = :now::timestamptz
where id = :id
returning id
