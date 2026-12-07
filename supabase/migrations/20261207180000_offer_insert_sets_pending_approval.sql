-- An offer that arrives from a client starts pending approval; it is not refused.
--
-- The old guard raised "Offers created from a client must start pending approval"
-- when a non-admin inserted an approved offer, which turned a filled-in form into
-- a dead end: there was no control anywhere to satisfy the rule. The rule now
-- sets the state itself.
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
    if not public.has_company_role(new.company_id, 'admin') then
      -- An agent's offer is held until an admin approves it.
      new.approval_status := 'pending_approval';
      new.approval_reason := coalesce(nullif(new.approval_reason, ''), 'Created by an agent');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists offers_guard_insert on public.offers;
create trigger offers_guard_insert
  before insert on public.offers
  for each row execute function public.guard_offer_insert();
