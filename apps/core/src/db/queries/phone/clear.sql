update phone_challenges set state = 'declined'
where account_id = :account and state = 'pending' and binding is null
returning id
