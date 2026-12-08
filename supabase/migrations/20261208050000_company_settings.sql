-- Per-company settings, as jsonb on the company row.
--
-- The app kept its settings (AI model, default offer validity, and the rest) in the
-- browser's copy of the workspace, so two people in the same company could work from
-- two different answers and neither would see the other's. Settings are a property of
-- the company, so they live on it.
--
-- Additive: the column arrives with an empty object as its default, nothing existing
-- is read or rewritten, and a company that has never saved settings reads back {}.
alter table public.companies
  add column if not exists settings jsonb not null default '{}'::jsonb;

comment on column public.companies.settings is
  'Company-wide settings, written only through /api/workspace/settings. Per-user interface preferences stay in the browser.';
