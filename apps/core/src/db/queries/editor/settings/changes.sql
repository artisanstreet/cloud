with changed as (
  select key, revision, ciphertext,
    sum(coalesce(octet_length(ciphertext), 0)) over (order by revision) as bytes,
    row_number() over (order by revision) as position
  from editor_settings
  where account_id = :account_id and revision > :after
)
select key, revision, ciphertext
from changed
where position = 1 or (position <= 256 and bytes <= 8388608)
order by revision
