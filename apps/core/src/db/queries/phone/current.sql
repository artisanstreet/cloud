select id, state, expires_at from phone_challenges
where binding = :binding and account_id = :account and factor_id = :factor
