update relay_tickets
set redeemed_at = now()
where token_hash = :token_hash
  and redeemed_at is null
  and expires_at > now()
returning account_id, machine_id, role, cnf_pub_x
