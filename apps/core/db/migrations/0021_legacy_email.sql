alter table accounts add column legacy_email boolean not null default false;

delete from sign_in_methods m
where m.kind = 'email'
and exists (select 1 from passkeys p where p.account_id = m.account_id);

update accounts a
set legacy_email = true
where a.deleted_at is null
and exists (select 1 from sign_in_methods m where m.account_id = a.id and m.kind = 'email');
