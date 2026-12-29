insert into connection_clients (id, name, redirect_uris)
values (:id, :name, :redirect_uris::text[])
returning id, created_at
