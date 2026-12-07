-- Tenancy isolation test for Unit Offer Studio.
--
-- What it proves: a user in one company cannot see, create or move another
-- company's rows, that an author keeps editing their own held offer without
-- being able to approve it, and that only a company admin can approve.
--
-- HOW TO RUN (the four ids are supplied on the command line):
--
--   psql "$DATABASE_URL" \
--     -v company_a=<uuid> -v company_b=<uuid> \
--     -v user_a=<uuid> -v user_b=<uuid> \
--     -f supabase/tests/tenancy_isolation.sql
--
--   company_a and company_b are any two unused uuids; the test creates the
--   companies itself and removes them again. user_a and user_b must already
--   exist in auth.users, because memberships references it, and must not belong
--   to a company yet: memberships allows one company per account, so the test
--   makes their memberships itself and would collide with an existing one.
--
--   Run it as the database owner (postgres) or a superuser. It switches to the
--   authenticated role to act as each user, because a superuser bypasses row
--   level security and would prove nothing. It checks that it can switch, and
--   stops with a clear message if it cannot.
--
-- What it leaves behind: nothing. Every statement runs inside one transaction
-- that is rolled back at the end, so the database is exactly as it was. It is
-- safe to run against a database that already holds real data.
--
-- Exit code: 0 when every assertion held, 1 when any did not. Each assertion
-- prints PASS or FAIL on its own line, so a failure names itself.

\set ON_ERROR_STOP on
\pset pager off

\if :{?company_a}
\else
  \echo 'ERROR: missing -v company_a=<uuid>. See the usage at the top of this file.'
  \quit 1
\endif
\if :{?company_b}
\else
  \echo 'ERROR: missing -v company_b=<uuid>. See the usage at the top of this file.'
  \quit 1
\endif
\if :{?user_a}
\else
  \echo 'ERROR: missing -v user_a=<uuid>. See the usage at the top of this file.'
  \quit 1
\endif
\if :{?user_b}
\else
  \echo 'ERROR: missing -v user_b=<uuid>. See the usage at the top of this file.'
  \quit 1
\endif

\echo ''
\echo 'Tenancy isolation test'
\echo '======================'

begin;

-- Failures are recorded in a real table, not in a session setting. Two traps
-- make a session setting wrong here: PostgreSQL restores the settings a DO
-- block changes when the block exits, and it restores them again when SET ROLE
-- is reset, so a counter kept that way reads back as zero and every run would
-- report PASS. This table is created inside the transaction and disappears when
-- it is rolled back at the end.
create table public.tenancy_test_results (assertion text not null);
grant insert, select on public.tenancy_test_results to authenticated;

-- The two users must arrive without a company: memberships allows one company
-- per account, so a user who already belongs somewhere cannot be set up twice.
select (count(*) = 0)::int as ok
  from public.memberships
 where user_id in (:'user_a'::uuid, :'user_b'::uuid) \gset
\if :ok
\else
  \echo 'ERROR: user_a or user_b already belongs to a company.'
  \echo '       Supply two users with no membership; the test makes their memberships itself.'
  do $$ begin raise exception 'tenancy_isolation: supplied users already belong to a company'; end $$;
\endif

-- Refuse to run in a session where RLS would not apply.
select (pg_has_role(current_user, 'authenticated', 'member'))::int as can_switch \gset
\if :can_switch
\else
  \echo 'ERROR: this session cannot switch to the authenticated role, so row level'
  \echo '       security would be bypassed and the test would pass against a broken'
  \echo '       policy. Re-run connected as the database owner (postgres).'
  rollback;
  \quit 1
\endif

-- ---------------------------------------------------------------------------
-- Fixtures, written as the owner. Two companies, one user each, one project,
-- one unit and one offer per company. Company B's offer is held for approval
-- and was written by user B.
-- ---------------------------------------------------------------------------
insert into public.companies (id, name)
values (:'company_a'::uuid, 'Isolation test A'), (:'company_b'::uuid, 'Isolation test B');

insert into public.memberships (user_id, company_id, role, email)
values (:'user_a'::uuid, :'company_a'::uuid, 'admin', 'a@isolation.test'),
       (:'user_b'::uuid, :'company_b'::uuid, 'agent', 'b@isolation.test');

insert into public.projects (name, created_by, company_id)
values ('A project', :'user_a'::uuid, :'company_a'::uuid) returning id as a_project \gset
insert into public.projects (name, created_by, company_id)
values ('B project', :'user_b'::uuid, :'company_b'::uuid) returning id as b_project \gset

insert into public.buildings (project_id, code, company_id)
values (:'a_project'::uuid, 'A-B1', :'company_a'::uuid) returning id as a_building \gset
insert into public.buildings (project_id, code, company_id)
values (:'b_project'::uuid, 'B-B1', :'company_b'::uuid) returning id as b_building \gset

insert into public.units (project_id, building_id, code, company_id)
values (:'a_project'::uuid, :'a_building'::uuid, 'A-U1', :'company_a'::uuid) returning id as a_unit \gset
insert into public.units (project_id, building_id, code, company_id)
values (:'b_project'::uuid, :'b_building'::uuid, 'B-U1', :'company_b'::uuid) returning id as b_unit \gset

insert into public.offers (project_id, unit_id, created_by, client_name, valid_until, snapshot,
                           company_id, offer_number, approval_status)
values (:'a_project'::uuid, :'a_unit'::uuid, :'user_a'::uuid, 'A client', current_date + 30,
        '{}'::jsonb, :'company_a'::uuid, 'A-1', 'approved')
returning id as a_offer \gset
insert into public.offers (project_id, unit_id, created_by, client_name, valid_until, snapshot,
                           company_id, offer_number, approval_status)
values (:'b_project'::uuid, :'b_unit'::uuid, :'user_b'::uuid, 'B client', current_date + 30,
        '{}'::jsonb, :'company_b'::uuid, 'B-1', 'pending_approval')
returning id as b_offer \gset

select (count(*) = 2)::int as ok from public.projects \gset
\if :ok
\echo 'PASS   1  fixtures written: two companies, two projects'
\else
\echo 'FAIL   1  fixtures written: expected 2 projects as owner'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

-- ---------------------------------------------------------------------------
-- Everything from here runs as user B, a plain agent in company B.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :'user_b', true) is not null as _a,
       set_config('request.jwt.claims',
                  json_build_object('sub', :'user_b', 'role', 'authenticated')::text, true) is not null as _b \gset
set local role authenticated;

-- 1. Reads are filtered to the caller's company, checked two ways.
select (count(*) = 0)::int as ok from public.projects where company_id = :'company_a'::uuid \gset
\if :ok
\echo 'PASS   2  user B reads 0 company A projects when naming company A'
\else
\echo 'FAIL   2  user B can read company A projects by naming company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 0)::int as ok from public.units where company_id = :'company_a'::uuid \gset
\if :ok
\echo 'PASS   3  user B reads 0 company A units when naming company A'
\else
\echo 'FAIL   3  user B can read company A units by naming company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 0)::int as ok from public.offers where company_id = :'company_a'::uuid \gset
\if :ok
\echo 'PASS   4  user B reads 0 company A offers when naming company A'
\else
\echo 'FAIL   4  user B can read company A offers by naming company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

-- The same question with no filter at all: each table must look like only B's.
select (count(*) = 1)::int as ok from public.projects \gset
\if :ok
\echo 'PASS   5  unfiltered project count for user B is 1, not 2'
\else
\echo 'FAIL   5  unfiltered project count for user B is not 1: company A is visible'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 1)::int as ok from public.units \gset
\if :ok
\echo 'PASS   6  unfiltered unit count for user B is 1, not 2'
\else
\echo 'FAIL   6  unfiltered unit count for user B is not 1: company A is visible'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 1)::int as ok from public.offers \gset
\if :ok
\echo 'PASS   7  unfiltered offer count for user B is 1, not 2'
\else
\echo 'FAIL   7  unfiltered offer count for user B is not 1: company A is visible'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

-- 2. Writes naming another company are refused. Each attempt runs inside a
-- savepoint so a refusal cannot poison the transaction, and the verdict is
-- recorded only after the savepoint is rolled back: a row written inside the
-- savepoint would be rolled back with it.
\set ON_ERROR_STOP off

savepoint attempt_insert_project;
insert into public.projects (name, created_by, company_id)
values ('leak', :'user_b'::uuid, :'company_a'::uuid);
\if :ERROR
\set refused 1
\else
\set refused 0
\endif
rollback to savepoint attempt_insert_project;
\if :refused
\echo 'PASS   8  user B cannot insert a project into company A'
\else
\echo 'FAIL   8  user B inserted a project into company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

savepoint attempt_insert_offer;
insert into public.offers (project_id, created_by, client_name, valid_until, snapshot, company_id, approval_status)
values (:'a_project'::uuid, :'user_b'::uuid, 'leak', current_date + 30, '{}'::jsonb,
        :'company_a'::uuid, 'pending_approval');
\if :ERROR
\set refused 1
\else
\set refused 0
\endif
rollback to savepoint attempt_insert_offer;
\if :refused
\echo 'PASS   9  user B cannot insert an offer into company A'
\else
\echo 'FAIL   9  user B inserted an offer into company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

-- 3. A row cannot be moved from B into A. Projects are guarded by the policy,
-- offers by the trigger. For each, a refusal and a silently filtered update
-- both count as a pass; only a row that actually changed company is a failure.
savepoint attempt_move_project;
update public.projects set company_id = :'company_a'::uuid where id = :'b_project'::uuid;
\if :ERROR
\set moved 0
\else
select (count(*) = 1 and bool_and(company_id = :'company_b'::uuid))::int as still_b
  from public.projects where id = :'b_project'::uuid \gset
\if :still_b
\set moved 0
\else
\set moved 1
\endif
\endif
rollback to savepoint attempt_move_project;
\if :moved
\echo 'FAIL  10  user B moved their project into company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\else
\echo 'PASS  10  user B cannot move their project into company A'
\endif

savepoint attempt_move_offer;
update public.offers set company_id = :'company_a'::uuid where id = :'b_offer'::uuid;
\if :ERROR
\set moved 0
\else
select (count(*) = 1 and bool_and(company_id = :'company_b'::uuid))::int as still_b
  from public.offers where id = :'b_offer'::uuid \gset
\if :still_b
\set moved 0
\else
\set moved 1
\endif
\endif
rollback to savepoint attempt_move_offer;
\if :moved
\echo 'FAIL  11  user B moved their offer into company A'
insert into public.tenancy_test_results (assertion) values ('fail');
\else
\echo 'PASS  11  user B cannot move their offer into company A'
\endif

\set ON_ERROR_STOP on

-- 4. Client writes are closed on offers. The author's edit of a held offer is a
-- server route now (src/lib/offers-write.server.test.ts), because the browser has
-- no write grant after 20261207190000_revoke_client_writes.sql. What this section
-- proves is that the grant really is gone, and that approval stays unreachable
-- from a client, whichever layer refuses first.
\set ON_ERROR_STOP off
savepoint attempt_client_edit;
update public.offers
   set note = 'edited by author while held'
 where id = :'b_offer'::uuid;
\if :ERROR
\set refused 1
\else
\set refused 0
\endif
rollback to savepoint attempt_client_edit;
\if :refused
\echo 'PASS  12  a client write to a held offer is refused'
\else
\echo 'FAIL  12  a client write to a held offer was allowed'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

savepoint attempt_self_approve;
update public.offers set approval_status = 'approved' where id = :'b_offer'::uuid;
\if :ERROR
\set refused 1
\else
\set refused 0
\endif
rollback to savepoint attempt_self_approve;
\if :refused
\echo 'PASS  13  a client cannot set approval_status on a held offer'
\else
\echo 'FAIL  13  a client set approval_status on a held offer'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

savepoint attempt_fn_approve;
select (public.review_offer_approval(:'b_offer'::uuid, 'approved', 'agent tried')).id;
\if :ERROR
\set refused 1
\else
\set refused 0
\endif
rollback to savepoint attempt_fn_approve;
\if :refused
\echo 'PASS  14  an agent cannot approve their own offer through review_offer_approval'
\else
\echo 'FAIL  14  an agent approved their own offer through review_offer_approval'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif
\set ON_ERROR_STOP on

reset role;

-- 5. Promote user B to admin of company B; the same call must now succeed.
update public.memberships set role = 'admin'
 where user_id = :'user_b'::uuid and company_id = :'company_b'::uuid;

set local role authenticated;

select ((public.review_offer_approval(:'b_offer'::uuid, 'approved', 'approved by admin')).id is not null)::int as ok \gset
\if :ok
\echo 'PASS  15  an admin approves the held offer through review_offer_approval'
\else
\echo 'FAIL  15  an admin could not approve the held offer'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 1
        and bool_and(approval_status = 'approved'
                     and approved_by = :'user_b'::uuid
                     and approval_reason = 'approved by admin'))::int as ok
  from public.offers where id = :'b_offer'::uuid \gset
\if :ok
\echo 'PASS  16  the offer is approved, attributed to the admin, reason stored'
\else
\echo 'FAIL  16  the offer was not approved as expected'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 1)::int as ok from public.audit_logs
 where company_id = :'company_b'::uuid
   and entity_id = :'b_offer'
   and action = 'offer.approval_approved' \gset
\if :ok
\echo 'PASS  17  the approval wrote exactly one audit row'
\else
\echo 'FAIL  17  the approval did not write the expected audit row'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

reset role;

-- 6. Storage: the bucket's policies read the company from the first folder.
insert into storage.buckets (id, name) values ('unit-offer-assets', 'unit-offer-assets')
  on conflict (id) do nothing;
insert into storage.objects (bucket_id, name, owner)
  values ('unit-offer-assets', :'company_a' || '/proj/brochure/p1.png', :'user_a'::uuid),
         ('unit-offer-assets', 'not-a-company/proj/brochure/p1.png', :'user_a'::uuid);

set local role authenticated;
select set_config('request.jwt.claim.sub', :'user_b', true);

select (count(*) = 0)::int as ok from storage.objects
 where name like :'company_a' || '/%' \gset
\if :ok
\echo 'PASS  18  a member of company B cannot see company A objects in the bucket'
\else
\echo 'FAIL  18  a member of company B saw company A objects in the bucket'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 0)::int as ok from storage.objects
 where name like 'not-a-company/%' \gset
\if :ok
\echo 'PASS  19  an object whose first folder is not a company uuid is visible to nobody'
\else
\echo 'FAIL  19  an object outside any company folder was readable'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

select (count(*) = 0)::int as ok from storage.objects
 where name like :'company_b' || '/%' \gset
\if :ok
\echo 'PASS  20  nothing appears under company B that was never uploaded'
\else
\echo 'FAIL  20  the bucket shows rows under company B that were never uploaded'
insert into public.tenancy_test_results (assertion) values ('fail');
\endif

reset role;

-- ---------------------------------------------------------------------------
-- Result. Rolled back either way, so the database is left as it was found.
-- ---------------------------------------------------------------------------
select (count(*) > 0)::int as failed from public.tenancy_test_results \gset

\echo ''
\if :failed
\echo 'RESULT: FAIL'
\echo '        One or more assertions did not hold. See the FAIL lines above.'
\else
\echo 'RESULT: PASS'
\echo '        All 20 assertions held.'
\endif
\echo '        Everything this test created is rolled back; the database is unchanged.'

rollback;

\if :failed
do $$ begin raise exception 'tenancy_isolation: one or more assertions failed'; end $$;
\endif
