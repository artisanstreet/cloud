update accounts
set passkey_handle = coalesce(passkey_handle, :handle)
where id = :id and deleted_at is null
returning passkey_handle, email, display_name
