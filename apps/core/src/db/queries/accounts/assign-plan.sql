update accounts
set plan = :plan, plan_extensions = :plan_extensions::text[]
where :account::text in (lower(id), email)
  and deleted_at is null
returning id, email
