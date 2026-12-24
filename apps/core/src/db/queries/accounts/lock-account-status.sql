select disabled_at,
  exists(select 1 from sign_in_methods m where m.account_id = accounts.id and m.kind in ('google', 'github')) as has_provider
from accounts
where id = :id and deleted_at is null
for update
