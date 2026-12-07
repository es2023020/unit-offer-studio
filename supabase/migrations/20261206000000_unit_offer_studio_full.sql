-- Complete Supabase Schema for Unit Offer Studio
-- Includes:
--   1. Role-based access control (admin / agent) & team invitations
--   2. Projects with 23-page proposal dossier, unnumbered (Spread 06) & numbered (Spread 18) master plans
--   3. Buildings, Floor-Plan Types (with room dimensions, terrace, dressing room, bathrooms) & Unit Availability
--   4. Brochure Pages (with slot_key & use_studio_layout for Spread 22 fix) & Project Documents Vault
--   5. Payment Plans & Immutable Offer Snapshots (with sequential numbering, approvals & audit logs)
--   6. Private Storage Bucket ('unit-offer-assets') with full SELECT/INSERT/UPDATE/DELETE policies

-- Re-runnable: applying this file twice is safe and changes nothing the second
-- time. Every object it creates is guarded (type, tables, functions, policies,
-- trigger) and the bucket insert is already ON CONFLICT DO NOTHING. What it
-- creates is unchanged: same columns, same policy expressions, same objects.

DO $$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'agent');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  email text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

DROP POLICY IF EXISTS "Team can view member roles" ON public.user_roles;
CREATE POLICY "Team can view member roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.has_role((SELECT auth.uid()), 'admin')
  );
DROP POLICY IF EXISTS "Admins can manage member roles" ON public.user_roles;
CREATE POLICY "Admins can manage member roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.project_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'agent',
  invited_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_invites TO authenticated;
GRANT ALL ON public.project_invites TO service_role;
ALTER TABLE public.project_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage team invitations" ON public.project_invites;
CREATE POLICY "Admins manage team invitations" ON public.project_invites
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  developer_name text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'active', 'archived')),
  master_plan_path text,
  unnumbered_master_plan_path text,
  brochure_pdf_path text,
  logo_path text,
  project_logo_path text,
  brand_color text NOT NULL DEFAULT '#1A3C34',
  developer_email text NOT NULL DEFAULT '',
  developer_phone text NOT NULL DEFAULT '',
  disclaimer text NOT NULL DEFAULT '',
  max_standard_discount_percent numeric(6,3) NOT NULL DEFAULT 10,
  vat_percent numeric(6,3) NOT NULL DEFAULT 0,
  registration_fee_percent numeric(6,3) NOT NULL DEFAULT 0,
  proposal_dossier jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view projects" ON public.projects;
CREATE POLICY "Team can view projects" ON public.projects
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage projects" ON public.projects;
CREATE POLICY "Admins manage projects" ON public.projects
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.brochure_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number > 0),
  image_path text NOT NULL,
  page_type text NOT NULL DEFAULT 'overview' CHECK (page_type IN ('cover', 'overview', 'location', 'amenities', 'renders', 'closing')),
  slot_key text,
  include_in_offer boolean NOT NULL DEFAULT true,
  use_studio_layout boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, page_number)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.brochure_pages TO authenticated;
GRANT ALL ON public.brochure_pages TO service_role;
ALTER TABLE public.brochure_pages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view brochure pages" ON public.brochure_pages;
CREATE POLICY "Team can view brochure pages" ON public.brochure_pages
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage brochure pages" ON public.brochure_pages;
CREATE POLICY "Admins manage brochure pages" ON public.brochure_pages
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.building_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  floor_plan_path text,
  specifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  terrace_area numeric(10,2),
  dressing_room text,
  bathrooms integer,
  room_dimensions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.building_types TO authenticated;
GRANT ALL ON public.building_types TO service_role;
ALTER TABLE public.building_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view building types" ON public.building_types;
CREATE POLICY "Team can view building types" ON public.building_types
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage building types" ON public.building_types;
CREATE POLICY "Admins manage building types" ON public.building_types
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  building_type_id uuid REFERENCES public.building_types(id) ON DELETE SET NULL,
  code text NOT NULL,
  master_plan_x numeric(5,2) CHECK (master_plan_x IS NULL OR master_plan_x BETWEEN 0 AND 100),
  master_plan_y numeric(5,2) CHECK (master_plan_y IS NULL OR master_plan_y BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buildings TO authenticated;
GRANT ALL ON public.buildings TO service_role;
ALTER TABLE public.buildings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view buildings" ON public.buildings;
CREATE POLICY "Team can view buildings" ON public.buildings
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage buildings" ON public.buildings;
CREATE POLICY "Admins manage buildings" ON public.buildings
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES public.buildings(id) ON DELETE RESTRICT,
  building_type_id uuid REFERENCES public.building_types(id) ON DELETE SET NULL,
  floor_plan_path text,
  code text NOT NULL,
  floor text NOT NULL DEFAULT '',
  unit_number text NOT NULL DEFAULT '',
  area numeric(12,2) NOT NULL DEFAULT 0 CHECK (area >= 0),
  bedrooms integer NOT NULL DEFAULT 0 CHECK (bedrooms >= 0),
  bathrooms integer,
  terrace_area numeric(10,2),
  dressing_room text,
  room_dimensions jsonb NOT NULL DEFAULT '[]'::jsonb,
  finishing text NOT NULL DEFAULT '',
  delivery_period text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold')),
  list_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (list_price >= 0),
  garage_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (garage_price >= 0),
  price_valid_until date,
  maintenance_percent numeric(6,3) NOT NULL DEFAULT 0 CHECK (maintenance_percent >= 0),
  maintenance_base text NOT NULL DEFAULT 'list_plus_garage' CHECK (maintenance_base IN ('list_price', 'list_plus_garage', 'plan_price')),
  reserved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reserved_until timestamptz,
  reservation_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.units TO authenticated;
GRANT ALL ON public.units TO service_role;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view units" ON public.units;
CREATE POLICY "Team can view units" ON public.units
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage units" ON public.units;
CREATE POLICY "Admins manage units" ON public.units
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.project_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('brochure', 'master_plan', 'floor_plan', 'spec_sheet', 'contract', 'price_list', 'other')),
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0,
  file_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_documents TO authenticated;
GRANT ALL ON public.project_documents TO service_role;
ALTER TABLE public.project_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view project documents" ON public.project_documents;
CREATE POLICY "Team can view project documents" ON public.project_documents
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage project documents" ON public.project_documents;
CREATE POLICY "Admins manage project documents" ON public.project_documents
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.payment_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  discount_percent numeric(6,3) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  start_date date NOT NULL,
  months_between_installments integer NOT NULL DEFAULT 1 CHECK (months_between_installments > 0),
  schedule_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  delivery_milestone text NOT NULL DEFAULT 'On delivery',
  garage_installments integer NOT NULL DEFAULT 1 CHECK (garage_installments > 0),
  validity_start date,
  validity_end date,
  applies_to_unit_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (validity_start IS NULL OR validity_end IS NULL OR validity_end >= validity_start)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_plans TO authenticated;
GRANT ALL ON public.payment_plans TO service_role;
ALTER TABLE public.payment_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view payment plans" ON public.payment_plans;
CREATE POLICY "Team can view payment plans" ON public.payment_plans
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Admins manage payment plans" ON public.payment_plans;
CREATE POLICY "Admins manage payment plans" ON public.payment_plans
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.units(id) ON DELETE SET NULL,
  created_by uuid NOT NULL,
  offer_number text,
  revision integer NOT NULL DEFAULT 1,
  parent_offer_id uuid REFERENCES public.offers(id) ON DELETE SET NULL,
  client_name text NOT NULL,
  client_email text NOT NULL DEFAULT '',
  client_phone text NOT NULL DEFAULT '',
  agent_name text NOT NULL DEFAULT '',
  agent_contact text NOT NULL DEFAULT '',
  offer_date date NOT NULL DEFAULT CURRENT_DATE,
  valid_until date NOT NULL,
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('draft', 'sent', 'accepted', 'expired')),
  approval_status text NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending_approval', 'rejected')),
  approved_by uuid,
  approval_reason text,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until >= offer_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.offers TO authenticated;
GRANT ALL ON public.offers TO service_role;
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Team can view offers" ON public.offers;
CREATE POLICY "Team can view offers" ON public.offers
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'));
DROP POLICY IF EXISTS "Team can create offers" ON public.offers;
CREATE POLICY "Team can create offers" ON public.offers
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'))
  );
DROP POLICY IF EXISTS "Team can update own offers or admins update any" ON public.offers;
CREATE POLICY "Team can update own offers or admins update any" ON public.offers
  FOR UPDATE TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'admin')
    OR (created_by = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'agent'))
  )
  WITH CHECK (
    public.has_role((SELECT auth.uid()), 'admin')
    OR (created_by = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'agent'))
  );
DROP POLICY IF EXISTS "Admins can remove offers" ON public.offers;
CREATE POLICY "Admins can remove offers" ON public.offers
  FOR DELETE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view audit logs" ON public.audit_logs;
CREATE POLICY "Admins can view audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));
DROP POLICY IF EXISTS "Team can insert audit logs" ON public.audit_logs;
CREATE POLICY "Team can insert audit logs" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent')
  );

CREATE OR REPLACE FUNCTION public.assign_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  assigned_role public.app_role;
  invite_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(74412401);

  IF NOT EXISTS (SELECT 1 FROM public.user_roles) THEN
    assigned_role := 'admin';
  ELSE
    SELECT id, role INTO invite_id, assigned_role
    FROM public.project_invites
    WHERE lower(email) = lower(NEW.email)
      AND accepted_at IS NULL
      AND expires_at > now()
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF invite_id IS NULL THEN
      RAISE EXCEPTION 'This email does not have an active invitation.';
    END IF;

    UPDATE public.project_invites SET accepted_at = now() WHERE id = invite_id;
  END IF;

  INSERT INTO public.user_roles (user_id, email, name, role)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    coalesce(NEW.raw_user_meta_data->>'name', split_part(coalesce(NEW.email, ''), '@', 1)),
    assigned_role
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_user_role() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS unit_offer_assign_role_after_signup ON auth.users;
CREATE TRIGGER unit_offer_assign_role_after_signup
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.assign_user_role();

-- Storage bucket & policies (SELECT + INSERT + UPDATE + DELETE for upsert support)
INSERT INTO storage.buckets (id, name, public)
VALUES ('unit-offer-assets', 'unit-offer-assets', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Team can view private project assets" ON storage.objects;
CREATE POLICY "Team can view private project assets" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'unit-offer-assets'
    AND (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'agent'))
  );
DROP POLICY IF EXISTS "Admins upload project assets" ON storage.objects;
CREATE POLICY "Admins upload project assets" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'unit-offer-assets' AND public.has_role((SELECT auth.uid()), 'admin'));
DROP POLICY IF EXISTS "Admins update project assets" ON storage.objects;
CREATE POLICY "Admins update project assets" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'unit-offer-assets' AND public.has_role((SELECT auth.uid()), 'admin'))
  WITH CHECK (bucket_id = 'unit-offer-assets' AND public.has_role((SELECT auth.uid()), 'admin'));
DROP POLICY IF EXISTS "Admins remove project assets" ON storage.objects;
CREATE POLICY "Admins remove project assets" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'unit-offer-assets' AND public.has_role((SELECT auth.uid()), 'admin'));
