with input as (select :sign_count::bigint as sign_count)
update passkeys p
set sign_count = input.sign_count, last_used_at = :now
from input
where p.id = :id
  and (p.sign_count < input.sign_count or (p.sign_count = 0 and input.sign_count = 0))
returning p.id
