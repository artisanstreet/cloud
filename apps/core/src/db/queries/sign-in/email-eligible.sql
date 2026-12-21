select legacy_email, email
from accounts
where id = :account_id and deleted_at is null
for update
