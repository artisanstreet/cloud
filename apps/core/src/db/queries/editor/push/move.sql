delete from editor_push_subscriptions
where destination_hash = :destination_hash and session_id <> :session_id
