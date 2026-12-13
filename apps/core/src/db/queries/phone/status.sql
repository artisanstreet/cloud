select id, state, expires_at from phone_challenges
where id = :id and account_id = :account and binding is null
