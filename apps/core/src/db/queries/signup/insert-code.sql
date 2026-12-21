insert into signup_codes (id, email, secret, expires_at)
values (:id, :email, :secret, :expires_at)
returning id
