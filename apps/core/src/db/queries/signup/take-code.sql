delete from signup_codes where id = :id and expires_at > :now
returning email
