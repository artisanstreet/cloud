select bytes_used
from relay_usage_monthly
where account_id = :account_id and period = :period
