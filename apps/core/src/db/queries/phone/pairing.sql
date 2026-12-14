select d.id, d.label
from passwords_devices d
join passwords_profiles p on p.id = d.profile_id
where p.account_id = :account and d.id = :device and d.revoked_at is null
  and d.label in ('Android','iPhone')
for update of d
