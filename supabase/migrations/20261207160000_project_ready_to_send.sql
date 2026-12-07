-- A project the admin has declared ready to send.
--
-- Offers are built from a price sheet long before the brochure is finished, so a
-- missing legal disclaimer or an unpinned building is a warning, not a reason to
-- refuse the document. Once an admin marks the project ready to send, those two
-- become requirements: nothing leaves the building half-finished after that.
alter table public.projects
  add column if not exists ready_to_send boolean not null default false;

comment on column public.projects.ready_to_send is
  'When true, creating an offer requires the legal disclaimer and the building master-plan pin.';
