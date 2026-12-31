delete from connections c
where not exists (select 1 from connection_tokens t where t.connection_id = c.id)
returning id
