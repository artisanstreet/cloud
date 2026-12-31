insert into editor_push_subscriptions (session_id, destination_hash, subscription)
select id, :destination_hash, :subscription
from sessions
where id = :session_id and account_id = :account_id and revoked_at is null and expires_at > :now
on conflict (session_id) do update
set destination_hash = excluded.destination_hash, subscription = excluded.subscription, updated_at = now()
returning session_id
