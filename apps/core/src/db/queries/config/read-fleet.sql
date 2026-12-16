select revision, preferences::text as preferences
from editor_fleet where account_id = :account_id
