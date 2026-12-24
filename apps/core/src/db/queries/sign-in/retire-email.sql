with retired as (
  update accounts set legacy_email = false where id = :account_id and legacy_email
  returning id
)
delete from sign_in_methods
where account_id in (select id from retired) and kind = 'email'
returning account_id
