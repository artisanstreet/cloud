select a.id from accounts a
where a.id = :account and (a.totp_enrolled_at is not null or exists(
  select 1 from phone_factors f where f.account_id = a.id
))
