insert into passwords_links (id, account_id, label, expires_at)
values (:id, :account, :label, :expires_at)
on conflict do nothing
returning id
