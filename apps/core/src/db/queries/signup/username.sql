select not exists(select 1 from accounts where username = :username) as available
from signup_codes
where id = :id and expires_at > :now and attempts < 5
