select m.id from machines m
join accounts a on a.id = m.account_id
where m.id = :machine_id and m.account_id = :account_id
  and m.revoked_at is null and a.disabled_at is null and a.deleted_at is null
for share of a, m
