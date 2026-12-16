select engine, seat, revision, ciphertext is not null as available
from editor_credentials where account_id = :account_id
order by engine, seat
