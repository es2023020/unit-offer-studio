-- Server-side provisioning creates accounts without an invitation.
--
-- The sign-up trigger refuses any account that has no invitation. That is the
-- right gate for the public sign-up endpoint, but it also fired for accounts an
-- administrator provisions from the server with the service role, which is now
-- the only way an account is created. This narrows the gate: the service role
-- may create an account and the caller then writes the membership itself (from
-- the provisioning admin's own membership); everyone else still needs an
-- invitation.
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
  caller_role text := coalesce(
    current_setting('request.jwt.claim.role', true),
    current_setting('role', true),
    ''
  );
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
    -- Provisioned from the server: no membership is granted here. The route
    -- that created the account writes the membership in the same request.
    if caller_role = 'service_role' then
      return NEW;
    end if;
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
