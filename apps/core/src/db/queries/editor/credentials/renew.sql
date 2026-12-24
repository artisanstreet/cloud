with input as (select :machine_id::text as machine_id)
update editor_credentials set renewer = input.machine_id, renewal_until = :until
from input
where account_id = :account_id and engine = :engine and seat = :seat and revision = :revision
  and ciphertext is not null
  and (renewer is null or renewer = input.machine_id or renewal_until <= :now)
returning revision
