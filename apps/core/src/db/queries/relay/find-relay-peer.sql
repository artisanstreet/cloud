select account_id
from relay_tickets
where machine_id = :machine_id
  and role = 'client'
  and cnf_pub_x = :cnf_pub_x
  and redeemed_at is not null
  and redeemed_at > :since
limit 1
