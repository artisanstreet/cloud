with account as (
  insert into accounts (id, email, legacy_email)
  values (:id, :email, true)
  on conflict (email) do nothing
  returning id, email
)
insert into sign_in_methods (account_id, kind, subject)
select id, 'email', email from account
