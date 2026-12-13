select a.id, a.email, p.id as profile_id
from accounts a left join passwords_profiles p on p.account_id = a.id
where a.id = :account and a.disabled_at is null and a.deleted_at is null
