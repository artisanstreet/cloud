insert into editor_fleet (account_id, revision, preferences)
values (:account_id, 1, :preferences::text::jsonb)
on conflict (account_id) do update
set revision = editor_fleet.revision + 1,
    preferences = editor_fleet.preferences || excluded.preferences
where not :initialize::boolean
  and editor_fleet.preferences is distinct from editor_fleet.preferences || excluded.preferences
returning revision, preferences::text as preferences
