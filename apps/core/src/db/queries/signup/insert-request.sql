insert into signup_requests (id, email, display_name, user_handle, challenge, expires_at)
values (:id, :email, :display_name, :user_handle, :challenge, :expires_at)
returning id
