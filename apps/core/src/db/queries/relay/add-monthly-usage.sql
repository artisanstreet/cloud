insert into relay_usage_monthly (account_id, period, bytes_used)
values (:account_id, :period, :delta_bytes)
on conflict (account_id, period) do update
  set bytes_used = relay_usage_monthly.bytes_used + excluded.bytes_used,
      updated_at = now()
returning bytes_used
