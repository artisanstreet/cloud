insert into relay_tickets (token_hash, account_id, machine_id, role, cnf_pub_x, cnf_ml_dsa_hash, expires_at)
values (:token_hash, :account_id, :machine_id, :role, :cnf_pub_x, nullif(:cnf_ml_dsa_hash::text, ''), :expires_at)
