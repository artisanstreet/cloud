select id, stamp, revision, signature
from passwords_deletions
where id = :id and owner_id = :profile_id
