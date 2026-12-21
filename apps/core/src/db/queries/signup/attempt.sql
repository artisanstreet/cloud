update signup_codes set attempts = attempts + 1
where id = :id and expires_at > :now and attempts < 5
returning secret
