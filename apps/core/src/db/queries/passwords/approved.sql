select account_id
from passwords_links
where id = :id and label = :label and expires_at > :now::timestamptz
