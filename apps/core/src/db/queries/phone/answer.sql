update phone_challenges
set state = :state
where id = :id and state = 'pending' and expires_at > :now::timestamptz
returning id
