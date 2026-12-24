select email, deleted_at, legacy_email
from accounts
where id = :id
