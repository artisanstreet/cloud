insert into desktop_grants
  (code_hash, challenge, account_id, totp_verified, expires_at)
values
  (:code_hash, :challenge, :account_id, :totp_verified, :expires_at)
on conflict (code_hash) do update
set account_id = excluded.account_id,
    totp_verified = excluded.totp_verified,
    expires_at = excluded.expires_at
where desktop_grants.redeemed_at is null
returning code_hash
