select p.session_id, p.subscription
from sessions s
join editor_push_subscriptions p on p.session_id = s.id
where s.account_id = :account_id and s.revoked_at is null and s.expires_at > :now
order by p.updated_at desc
limit 32
