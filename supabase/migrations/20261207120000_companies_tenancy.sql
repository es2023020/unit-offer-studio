-- Company tenancy for Unit Offer Studio.
--
-- Why this file exists: 20261206000000_unit_offer_studio_full.sql is role-only.
-- Every policy on it says "any authenticated admin or agent", so on a shared
-- deployment one customer can read another customer's projects, units, offers,
-- clients and PDFs. That is fine for a single company and fatal for a product
-- sold to several developers.
--
-- What this does: every tenant row carries a company_id, and every policy asks
-- membership of that company. Membership is read from public.memberships for
-- the authenticated user only (auth.uid()). No policy ever trusts a company id
-- supplied by the caller: the id on the row is the one being checked, and the
-- caller must already belong to it.
--
-- Shape kept deliberately small: one company per account, two roles (admin,
-- agent), no per-project permissions, no cross-company sharing.
--
-- Storage: the policies at the end of this file read the company from the first
-- folder of the object name. supabase/tests/tenancy_isolation.sql exercises them
-- as two companies: one uploads under its own company folder and the other cannot
-- see or overwrite it, and an object whose first folder is not a company uuid is
-- visible to nobody.
--
-- Editing rules on offers: while an offer is held for approval its author still
-- edits the client, unit, pricing and notes, so a typo never has to wait for an
-- admin. That edit does not happen through a client write. 20261207190000_
-- revoke_client_writes.sql takes the write grants away from the browser, so the
-- author's change goes through the server route, which verifies the caller before
-- it writes anything. What a non-admin cannot change, on any offer, is the
-- approval (status, reason, approver), the price validity date while the offer is
-- held, the company, and the offer number, which is server-assigned. Admins are
-- otherwise unrestricted. guard_offer_update() still enforces those fields on any
-- path that does write, and src/lib/offers-write.server.test.ts proves the route
-- applies them.
--
-- Safe to re-run: tables use IF NOT EXISTS, columns use IF NOT EXISTS, every
-- policy and trigger is dropped by name before it is created, and functions use
-- CREATE OR REPLACE. The one destructive step (backfilling company_id on any
-- pre-existing rows) only runs when orphan rows exist.
--
-- Run it as one script in the Supabase SQL editor so a failure rolls back
-- instead of leaving half a schema. No BEGIN/COMMIT here on purpose: the
-- editor owns the transaction.

-- 1. Companies and memberships ------------------------------------------------

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.companies enable row level security;
grant select, update on public.companies to authenticated;
grant all on public.companies to service_role;

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  company_id uuid references public.companies(id) on delete cascade not null,
  email text not null default '',
  name text not null default '',
  role public.app_role not null,
  created_at timestamptz not null default now(),
  -- One company per account to start. Dropping this constraint is the whole
  -- change needed later to let a person belong to several companies.
  unique (user_id)
);
create index if not exists memberships_company_idx on public.memberships (company_id);
alter table public.memberships enable row level security;
grant select, insert, update, delete on public.memberships to authenticated;
grant all on public.memberships to service_role;

-- Membership helpers. SECURITY DEFINER so a policy can call them without
-- needing SELECT on memberships itself; the search_path is pinned.
create or replace function public.is_member(_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.user_id = (select auth.uid())
      and m.company_id = _company_id
  );
$$;

create or replace function public.has_company_role(_company_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.user_id = (select auth.uid())
      and m.company_id = _company_id
      and m.role = _role
  );
$$;

-- A company is visible to its members and editable by its admins. Creating a
-- company has no policy on purpose: it happens in the signup server function,
-- which runs as service_role.
drop policy if exists "Members read own company" on public.companies;
create policy "Members read own company" on public.companies
  for select to authenticated
  using (public.is_member(id));
drop policy if exists "Company admins rename own company" on public.companies;
create policy "Company admins rename own company" on public.companies
  for update to authenticated
  using (public.has_company_role(id, 'admin'))
  with check (public.has_company_role(id, 'admin'));

-- Members see who else is in their company; admins manage those rows. A user
-- can never add themselves to a company they do not already administer.
drop policy if exists "Members read own company memberships" on public.memberships;
create policy "Members read own company memberships" on public.memberships
  for select to authenticated
  using (public.is_member(company_id));
drop policy if exists "Company admins manage memberships" on public.memberships;
create policy "Company admins manage memberships" on public.memberships
  for all to authenticated
  using (public.has_company_role(company_id, 'admin'))
  with check (public.has_company_role(company_id, 'admin'));

-- The old flat role table becomes inert: its policies are gone below and its
-- grants are revoked, so nothing can read or write it through the API.
revoke all on public.user_roles from authenticated;

-- 2. company_id on every tenant table -----------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'units', 'buildings', 'building_types', 'brochure_pages',
    'payment_plans', 'project_documents', 'offers', 'audit_logs', 'project_invites'
  ]
  loop
    execute format(
      'alter table public.%I add column if not exists company_id uuid references public.companies(id) on delete cascade',
      t);
  end loop;
end $$;

-- Backfill only if this is being applied on top of existing rows. On a fresh
-- project nothing here runs.
do $$
declare
  t text;
  c bigint;
  orphans bigint := 0;
  bootstrap uuid;
begin
  foreach t in array array[
    'projects', 'units', 'buildings', 'building_types', 'brochure_pages',
    'payment_plans', 'project_documents', 'offers', 'audit_logs', 'project_invites'
  ]
  loop
    execute format('select count(*) from public.%I where company_id is null', t) into c;
    orphans := orphans + c;
  end loop;

  if orphans > 0 then
    insert into public.companies (name) values ('Imported workspace') returning id into bootstrap;
    foreach t in array array[
      'projects', 'units', 'buildings', 'building_types', 'brochure_pages',
      'payment_plans', 'project_documents', 'offers', 'audit_logs', 'project_invites'
    ]
    loop
      execute format('update public.%I set company_id = $1 where company_id is null', t) using bootstrap;
    end loop;

    if to_regclass('public.user_roles') is not null then
      insert into public.memberships (user_id, company_id, email, name, role)
      select ur.user_id, bootstrap, ur.email, ur.name, ur.role
      from public.user_roles ur
      on conflict (user_id) do nothing;
    end if;
  end if;
end $$;

-- Now that no row can be orphaned, the column is required.
do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'units', 'buildings', 'building_types', 'brochure_pages',
    'payment_plans', 'project_documents', 'offers', 'audit_logs', 'project_invites'
  ]
  loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t
        and column_name = 'company_id' and is_nullable = 'YES'
    ) then
      execute format('alter table public.%I alter column company_id set not null', t);
    end if;
  end loop;
end $$;

-- 3. Policies: membership on reads, admin of that company on writes -----------

drop policy if exists "Team can view member roles" on public.user_roles;
drop policy if exists "Admins can manage member roles" on public.user_roles;

drop policy if exists "Team can view projects" on public.projects;
drop policy if exists "Admins manage projects" on public.projects;
drop policy if exists "Members read own company projects" on public.projects;
drop policy if exists "Company admins write projects" on public.projects;
create policy "Members read own company projects" on public.projects
  for select to authenticated using (public.is_member(company_id));
create policy "Company admins write projects" on public.projects
  for all to authenticated
  using (public.has_company_role(company_id, 'admin'))
  with check (public.has_company_role(company_id, 'admin'));

do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('units', 'units'),
      ('buildings', 'buildings'),
      ('building_types', 'building types'),
      ('brochure_pages', 'brochure pages'),
      ('payment_plans', 'payment plans'),
      ('project_documents', 'project documents')
    ) as t(tbl, label)
  loop
    execute format('drop policy if exists %I on public.%I', 'Team can view ' || spec.label, spec.tbl);
    execute format('drop policy if exists %I on public.%I', 'Admins manage ' || spec.label, spec.tbl);
    execute format('drop policy if exists %I on public.%I', 'Members read own company ' || spec.label, spec.tbl);
    execute format('drop policy if exists %I on public.%I', 'Company admins write ' || spec.label, spec.tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_member(company_id))',
      'Members read own company ' || spec.label, spec.tbl);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.has_company_role(company_id, %L)) with check (public.has_company_role(company_id, %L))',
      'Company admins write ' || spec.label, spec.tbl, 'admin', 'admin');
  end loop;
end $$;

-- Offers.
drop policy if exists "Team can view offers" on public.offers;
drop policy if exists "Team can create offers" on public.offers;
drop policy if exists "Team can update own offers or admins update any" on public.offers;
drop policy if exists "Admins can remove offers" on public.offers;
drop policy if exists "Members read own company offers" on public.offers;
drop policy if exists "Members create own company offers" on public.offers;
drop policy if exists "Authors update own offers until held" on public.offers;
drop policy if exists "Authors update own offers" on public.offers;
drop policy if exists "Company admins delete offers" on public.offers;

create policy "Members read own company offers" on public.offers
  for select to authenticated using (public.is_member(company_id));
create policy "Members create own company offers" on public.offers
  for insert to authenticated
  with check (public.is_member(company_id) and created_by = (select auth.uid()));
-- The author keeps the row for the whole lifecycle, held or not; which columns
-- they may change is decided by guard_offer_update(), not by this policy.
create policy "Authors update own offers" on public.offers
  for update to authenticated
  using (
    public.has_company_role(company_id, 'admin')
    or (public.is_member(company_id) and created_by = (select auth.uid()))
  )
  with check (
    public.has_company_role(company_id, 'admin')
    or (public.is_member(company_id) and created_by = (select auth.uid()))
  );
create policy "Company admins delete offers" on public.offers
  for delete to authenticated using (public.has_company_role(company_id, 'admin'));

-- A row can never move to another company, and an offer number is never
-- rewritten by a client. Beyond that a non-admin may not touch the approval
-- fields, and may not move the price validity date while the offer is held.
-- auth.uid() is null when the server itself writes, which is how the approval
-- function and the importer get through.
create or replace function public.guard_offer_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'An offer cannot move to another company';
  end if;

  if new.offer_number is distinct from old.offer_number then
    raise exception 'An offer number is assigned by the server and cannot be changed';
  end if;

  if (select auth.uid()) is null then
    return new;
  end if;

  if public.has_company_role(old.company_id, 'admin') then
    return new;
  end if;

  if new.approval_status is distinct from old.approval_status
     or new.approval_reason is distinct from old.approval_reason
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Only a company admin can change an offer approval';
  end if;

  if old.approval_status = 'pending_approval'
     and new.valid_until is distinct from old.valid_until then
    raise exception 'The price validity date of a held offer can only be changed by a company admin';
  end if;

  return new;
end $$;

drop trigger if exists offers_guard_update on public.offers;
create trigger offers_guard_update
  before update on public.offers
  for each row execute function public.guard_offer_update();

-- A client insert can never arrive pre-approved: anything written straight from
-- the browser starts held, and only the server function sets the real decision.
create or replace function public.guard_offer_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    if not public.is_member(new.company_id) then
      raise exception 'Not a member of this company';
    end if;
    if new.created_by is distinct from (select auth.uid()) then
      raise exception 'An offer must be created by the signed-in user';
    end if;
    if new.approval_status is distinct from 'pending_approval'
       and not public.has_company_role(new.company_id, 'admin') then
      raise exception 'Offers created from a client must start pending approval';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists offers_guard_insert on public.offers;
create trigger offers_guard_insert
  before insert on public.offers
  for each row execute function public.guard_offer_insert();

-- Audit log: company admins read it; only the server writes it.
drop policy if exists "Admins can view audit logs" on public.audit_logs;
drop policy if exists "Team can insert audit logs" on public.audit_logs;
drop policy if exists "Company admins read audit logs" on public.audit_logs;
create policy "Company admins read audit logs" on public.audit_logs
  for select to authenticated using (public.has_company_role(company_id, 'admin'));
revoke insert on public.audit_logs from authenticated;

-- Invitations belong to one company and only its admins touch them.
drop policy if exists "Admins manage team invitations" on public.project_invites;
drop policy if exists "Company admins manage invitations" on public.project_invites;
create policy "Company admins manage invitations" on public.project_invites
  for all to authenticated
  using (public.has_company_role(company_id, 'admin'))
  with check (public.has_company_role(company_id, 'admin'));

-- 4. Storage: objects live under <company_id>/... and only members read them --

-- Reads the company id out of the object path, returning null when the first
-- folder is not a uuid (so a stray object cannot raise inside a policy).
create or replace function public.storage_company_id(_object_name text)
returns uuid
language plpgsql
immutable
as $$
declare
  first_folder text := split_part(coalesce(_object_name, ''), '/', 1);
begin
  if first_folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return first_folder::uuid;
  end if;
  return null;
end $$;

drop policy if exists "Team can view private project assets" on storage.objects;
drop policy if exists "Admins upload project assets" on storage.objects;
drop policy if exists "Admins update project assets" on storage.objects;
drop policy if exists "Admins remove project assets" on storage.objects;
drop policy if exists "Members read own company assets" on storage.objects;
drop policy if exists "Company admins write own company assets" on storage.objects;

create policy "Members read own company assets" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'unit-offer-assets'
    and public.is_member(public.storage_company_id(name))
  );
create policy "Company admins write own company assets" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'unit-offer-assets'
    and public.has_company_role(public.storage_company_id(name), 'admin')
  )
  with check (
    bucket_id = 'unit-offer-assets'
    and public.has_company_role(public.storage_company_id(name), 'admin')
  );

-- 5. Offer numbering: one sequence per company, server-side -------------------
-- The server composes the display number (PREFIX-YEAR-SEQ); this only hands out
-- the next integer under a row lock, so two agents cannot get the same one.
create table if not exists public.offer_counters (
  company_id uuid primary key references public.companies(id) on delete cascade,
  last_number integer not null default 0
);
alter table public.offer_counters enable row level security;
grant all on public.offer_counters to service_role;

create or replace function public.next_offer_number(_company_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  next_value integer;
begin
  if (select auth.uid()) is not null and not public.is_member(_company_id) then
    raise exception 'Not a member of this company';
  end if;
  insert into public.offer_counters (company_id, last_number)
  values (_company_id, 1)
  on conflict (company_id) do update set last_number = public.offer_counters.last_number + 1
  returning last_number into next_value;
  return next_value;
end $$;

-- 6. The approval path the server calls --------------------------------------
-- One function for approve and reject, so the queue and the preview cannot
-- drift, and so the decision is checked against the caller's membership rather
-- than against anything the client sends.
create or replace function public.review_offer_approval(
  _offer_id uuid,
  _decision text,
  _reason text default null
)
returns public.offers
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.offers;
  actor_email text := '';
begin
  if _decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected';
  end if;

  select * into target from public.offers where id = _offer_id;
  if target.id is null then
    raise exception 'Offer not found';
  end if;

  if (select auth.uid()) is not null then
    if not public.has_company_role(target.company_id, 'admin') then
      raise exception 'Only a company admin can decide an approval';
    end if;
    select coalesce(m.email, '') into actor_email
    from public.memberships m
    where m.user_id = (select auth.uid()) and m.company_id = target.company_id;
  end if;

  if target.approval_status <> 'pending_approval' then
    raise exception 'This offer is not waiting for approval';
  end if;

  update public.offers
     set approval_status = _decision,
         approval_reason = coalesce(nullif(btrim(coalesce(_reason, '')), ''), approval_reason),
         approved_by = (select auth.uid())
   where id = _offer_id
  returning * into target;

  insert into public.audit_logs (company_id, actor_id, actor_email, action, entity_type, entity_id, summary)
  values (
    target.company_id,
    (select auth.uid()),
    coalesce(actor_email, ''),
    'offer.approval_' || _decision,
    'offer',
    target.id::text,
    coalesce(target.offer_number, target.id::text) || ' ' || _decision
  );

  return target;
end $$;

revoke all on function public.review_offer_approval(uuid, text, text) from public;
grant execute on function public.review_offer_approval(uuid, text, text) to authenticated, service_role;

-- 7. Verification, to run by hand after applying ------------------------------
-- Two companies, one user in each. As company B's user:
--   select count(*) from public.projects where company_id = '<company A id>';   -- must be 0
-- With the session set to company B's user, this must equal only B's own rows:
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<company B user id>","role":"authenticated"}';
--   select count(*) from public.projects;   -- must equal B's project count, never more
--   insert into public.projects (name, created_by, company_id)
--     values ('x', '<company B user>', '<company A id>');   -- must be refused
