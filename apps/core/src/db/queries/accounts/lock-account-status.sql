select disabled_at
from accounts
where id = :id
for update
