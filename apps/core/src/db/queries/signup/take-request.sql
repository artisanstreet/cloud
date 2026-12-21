delete from signup_requests where id = :id and expires_at > :now
returning email, display_name, user_handle
