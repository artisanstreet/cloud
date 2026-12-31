alter table machines add column if not exists ml_dsa_key text;

alter table relay_tickets add column if not exists cnf_ml_dsa_hash text;
