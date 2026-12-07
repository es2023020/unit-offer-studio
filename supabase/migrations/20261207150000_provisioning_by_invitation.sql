-- Provisioning goes through invitations, not through a role check.
--
-- An earlier attempt let the sign-up trigger recognise the service role and skip
-- the invitation. That branch could never fire: GoTrue creates the account over
-- its own connection as supabase_auth_admin, so the request's role claim is unset
-- and the role is never 'service_role'. A dead branch that looks like a security
-- control is worse than no branch, so it is removed here and the refusal is
-- restored exactly as it was for everyone.
--
-- Provisioning now does what a real customer's sign-up already proved works:
-- write an invitation for the address and company, then create the account. The
-- trigger consumes the invitation and writes the membership with the
-- invitation's company and role, so the company still never comes from a request.
--
-- Safe to re-run: CREATE OR REPLACE only.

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
