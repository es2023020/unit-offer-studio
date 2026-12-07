-- The browser reads the database; it never writes it.
--
-- Every mutation goes through an /api route, which resolves the company from the
-- caller's membership, writes with the service role and scopes each statement to
-- that company. While authenticated still held INSERT/UPDATE/DELETE, a browser
-- could write any row the policies allowed and, worse, could report a write that
-- never happened. Removing the grants makes the API route the only writer, and
-- makes a stray direct write fail loudly instead of half-working.
--
-- SELECT stays: hydration is a legitimate client read.

revoke insert, update, delete on public.projects from authenticated;
revoke insert, update, delete on public.brochure_pages from authenticated;
revoke insert, update, delete on public.building_types from authenticated;
revoke insert, update, delete on public.buildings from authenticated;
revoke insert, update, delete on public.units from authenticated;
revoke insert, update, delete on public.project_documents from authenticated;
revoke insert, update, delete on public.payment_plans from authenticated;
revoke insert, update, delete on public.offers from authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;
revoke insert, update, delete on public.memberships from authenticated;
revoke insert, update, delete on public.project_invites from authenticated;
revoke insert, update, delete on public.companies from authenticated;

-- Approvals still run as the caller, because review_offer_approval() is security
-- definer and reads auth.uid() to check the caller is an admin. The function keeps
-- its grant; the table it updates no longer needs one.
grant execute on function public.review_offer_approval(uuid, text, text) to authenticated;
