-- Where each project field came from.
--
-- The brochure fills a project's copy, and a value he cannot trace is a value he
-- cannot trust: "self-sufficient, page 8" is checkable, "self-sufficient" is not.
-- The map is field name to the page index of the file the value was read from,
-- written by the import that filled it. An empty object means the field was typed
-- or uploaded by hand, which needs no page.
alter table public.projects
  add column if not exists field_sources jsonb not null default '{}'::jsonb;

comment on column public.projects.field_sources is
  'Field name to the page index of the brochure the value was read from. Hand-entered or uploaded values are absent.';
