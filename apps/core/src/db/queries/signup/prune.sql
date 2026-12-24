with stale as (
  delete from signup_codes where expires_at < :before
)
delete from signup_requests where expires_at < :cutoff
