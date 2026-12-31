delete from relay_tickets
where token_hash = :token_hash
  and account_id = :account_id
  and machine_id = :machine_id
  and role = 'client'
  and cnf_pub_x = :cnf_pub_x
  and cnf_ml_dsa_hash is not distinct from nullif(:cnf_ml_dsa_hash::text, '')
  and redeemed_at is null
  and expires_at > greatest(now(), :now)
  and exists (
    select 1
    from machines m
    where m.id = relay_tickets.machine_id
      and m.account_id = relay_tickets.account_id
      and m.revoked_at is null
  )
returning account_id
