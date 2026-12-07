-- Keep the sheet's own label for a unit.
--
-- A developer export often has a per-unit "Building Name" column. That column is
-- not a building (one building per project is used instead), but the value is
-- what the sales team calls the unit on the phone, so it is stored beside the
-- code rather than thrown away.
alter table public.units
  add column if not exists source_label text;

comment on column public.units.source_label is
  'The label this unit carried in the availability sheet it was imported from.';
