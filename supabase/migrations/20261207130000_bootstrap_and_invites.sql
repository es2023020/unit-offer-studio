-- Bootstrap and invitations.
--
-- Two gaps this closes, both of which block the first real customer.
--
-- 1. There was no way to create the first company. Every account is invite-only
--    (assign_user_role raised "This email does not have an active invitation."),
--    and an invitation needs a company, so a fresh database could never produce
--    its first admin. bootstrap_workspace() below creates the company and one
--    admin invitation for a named email, and refuses to run once a company
--    exists, so it can never quietly make a second tenant.
--
-- 2. Signing up consumed an invitation into public.user_roles, which has no
--    company and is no longer readable by clients after the tenancy migration.
--    The new trigger turns an invitation into a membership in the invitation's
--    own company, with the invitation's role. The company comes from the
--    invitation row, never from anything the caller sends, so an invitation for
--    one company cannot create a membership in another.
--
-- How to use it, once, on a fresh database, before anyone signs up:
--   select public.bootstrap_workspace('Unit Offer Studio', 'elsayedshoeip70@gmail.com');
--   (or run supabase/seed/first_company.sql, which does exactly that)
-- Then that address signs up through the app and lands as the admin of the
-- company that was just created.
--
-- Safe to re-run: functions use CREATE OR REPLACE, the trigger is dropped before
-- it is created, and the column change is idempotent.

-- 1. An invitation created by the bootstrap has no inviting user yet.
alter table public.project_invites alter column invited_by drop not null;

-- 2. The first company. Refuses to create a second one, ever.
create or replace function public.bootstrap_workspace(
  _company_name text,
  _admin_email text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_company uuid;
  new_company uuid;
  clean_email text := lower(btrim(coalesce(_admin_email, '')));
begin
  if clean_email = '' or position('@' in clean_email) = 0 then
    raise exception 'bootstrap_workspace needs a real admin email address';
  end if;

  select id into existing_company from public.companies limit 1;
  if existing_company is not null then
    raise exception 'This workspace already has a company (%). Bootstrap refuses to create a second one.', existing_company;
  end if;

  insert into public.companies (name)
  values (coalesce(nullif(btrim(_company_name), ''), 'Unit Offer Studio'))
  returning id into new_company;

  insert into public.project_invites (company_id, email, role, invited_by, expires_at)
  values (new_company, clean_email, 'admin', null, now() + interval '30 days');

  return new_company;
end $$;

revoke all on function public.bootstrap_workspace(text, text) from public, anon, authenticated;
grant execute on function public.bootstrap_workspace(text, text) to service_role;

-- 3. An invitation written by a signed-in admin takes that admin's own company.
--    The client never sends a company id, and if it sends one for a company it
--    does not belong to, the insert policy refuses it.
create or replace function public.default_invite_company()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := (select auth.uid());
  own_company uuid;
begin
  if new.company_id is not null then
    return new;
  end if;

  if caller is null then
    raise exception 'An invitation needs a company_id when the server creates it';
  end if;

  select m.company_id into own_company from public.memberships m where m.user_id = caller;
  if own_company is null then
    raise exception 'Only a member of a company can invite someone to it';
  end if;

  new.company_id := own_company;
  return new;
end $$;

revoke all on function public.default_invite_company() from public, anon, authenticated;

drop trigger if exists project_invites_default_company on public.project_invites;
create trigger project_invites_default_company
  before insert on public.project_invites
  for each row execute function public.default_invite_company();

-- 4. Signing up consumes an invitation into a membership.
create or replace function public.assign_membership_on_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.project_invites;
  existing_company uuid;
begin
  perform pg_advisory_xact_lock(74412402);

  select * into invite
  from public.project_invites
  where lower(email) = lower(coalesce(NEW.email, ''))
    and accepted_at is null
    and expires_at > now()
  order by created_at asc
  limit 1
  for update;

  if invite.id is null then
    raise exception 'This email does not have an active invitation.';
  end if;

  if invite.company_id is null then
    raise exception 'That invitation is not attached to a company.';
  end if;

  select m.company_id into existing_company
  from public.memberships m
  where m.user_id = NEW.id;

  if existing_company is not null and existing_company <> invite.company_id then
    raise exception 'This account already belongs to another company.';
  end if;

  insert into public.memberships (user_id, company_id, role, email, name)
  values (
    NEW.id,
    invite.company_id,
    invite.role,
    coalesce(NEW.email, ''),
    coalesce(NEW.raw_user_meta_data ->> 'name', split_part(coalesce(NEW.email, ''), '@', 1))
  )
  on conflict (user_id) do update set role = excluded.role;

  update public.project_invites set accepted_at = now() where id = invite.id;

  return NEW;
end $$;

revoke all on function public.assign_membership_on_signup() from public, anon, authenticated;

drop trigger if exists unit_offer_assign_role_after_signup on auth.users;
drop trigger if exists unit_offer_assign_membership_after_signup on auth.users;
create trigger unit_offer_assign_membership_after_signup
  after insert on auth.users
  for each row execute function public.assign_membership_on_signup();

-- 5. Check it by hand:
--   select public.bootstrap_workspace('Unit Offer Studio', 'elsayedshoeip70@gmail.com');
--   select public.bootstrap_workspace('Second Company', 'someone@else.test');  -- must raise
--   select c.name, i.email, i.role from public.companies c
--     join public.project_invites i on i.company_id = c.id;
