insert into passwords_profiles (id, account_id, kem, signer)
values (:id, :account, :kem, :signer)
on conflict do nothing
returning id
