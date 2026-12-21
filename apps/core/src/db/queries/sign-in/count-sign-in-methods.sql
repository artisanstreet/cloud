select count(*)::int as n
from (
  select account_id from sign_in_methods
  union all
  select account_id from passkeys
) methods
where account_id = :account_id
