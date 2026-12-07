-- The first company, and the admin invitation that lets its owner sign in.
--
-- Run this once, in the Supabase SQL editor, on a fresh database and before
-- anyone signs up. It is safe to run again: the function refuses as soon as a
-- company exists, so it cannot create a second tenant.
--
-- Change the two values if the customer or the address is different. The email
-- must match the address the admin will use to sign up; that sign-up consumes
-- the invitation and creates the admin membership.
--
--   select public.bootstrap_workspace('Unit Offer Studio', 'elsayedshoeip70@gmail.com');
--
-- Then check what was created:
--
--   select c.id as company_id, c.name, i.email, i.role, i.expires_at
--     from public.companies c
--     join public.project_invites i on i.company_id = c.id;

select public.bootstrap_workspace('Unit Offer Studio', 'elsayedshoeip70@gmail.com') as company_id;
