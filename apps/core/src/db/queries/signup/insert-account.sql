insert into accounts (id, email, username, display_name, passkey_handle)
values (:id, :email, :username, :display_name, :user_handle)
on conflict do nothing
returning id
