select count(*)::integer as entries,
  coalesce(sum(octet_length(ciphertext)), 0)::integer as bytes
from editor_settings where account_id = :account_id
