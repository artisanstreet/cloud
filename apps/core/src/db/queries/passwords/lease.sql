with clock as (select :now::timestamptz as instant)
update passwords_releases r
set last_used_at = clock.instant, uses = r.uses + 1
from passwords_vaults v
join passwords_profiles p on p.id = v.owner_id
join accounts a on a.id = p.account_id
cross join clock
where r.id = :id and v.id = r.vault_id and r.revision = v.revision
  and a.disabled_at is null and a.deleted_at is null and r.expires_at > clock.instant
returning r.envelope
