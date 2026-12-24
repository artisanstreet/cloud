alter table editor_credentials
  add column renewer text,
  add column renewal_until timestamptz,
  add constraint editor_credentials_renewal check ((renewer is null) = (renewal_until is null));
