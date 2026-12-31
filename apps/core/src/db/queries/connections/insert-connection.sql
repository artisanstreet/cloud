insert into connections (id, account_id, client_id, name)
select :id, :account_id, k.id, k.name
from connection_clients k
where k.id = :client_id
returning id, name
