delete from passwords_links
where id = :id and account_id = :account and label = :label and expires_at > :now::timestamptz
returning id
