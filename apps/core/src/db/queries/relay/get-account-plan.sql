select plan, plan_extensions
from accounts
where id = :account_id
  and deleted_at is null
  and disabled_at is null
