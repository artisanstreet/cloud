insert into phone_challenges
(id, account_id, device_id, factor_id, action, binding, recovery_hash, requester, country, expires_at)
values (:id, :account, :device, :factor, :action, :binding, :recovery_hash, :requester, :country, :expires_at)
on conflict do nothing
returning id
