select exists (
  select 1
  from sessions s
  join editor_push_subscriptions p on p.session_id = s.id
  where s.account_id = :account_id and s.revoked_at is null and s.expires_at > :now
) as enabled
