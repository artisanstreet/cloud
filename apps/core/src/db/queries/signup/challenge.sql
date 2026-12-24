select challenge from signup_requests where id = :id and expires_at > :now
