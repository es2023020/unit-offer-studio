CREATE TYPE public.app_role AS ENUM ('admin', 'agent');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own role" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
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

CREATE TABLE public.project_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'agent' CHECK (role = 'agent'),
  invited_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_invites TO authenticated;
GRANT ALL ON public.project_invites TO service_role;
ALTER TABLE public.project_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage team invitations" ON public.project_invites
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  developer_name text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'active', 'archived')),
  master_plan_path text,
  brochure_pdf_path text,
  developer_email text NOT NULL DEFAULT '',
  developer_phone text NOT NULL DEFAULT '',
  disclaimer text NOT NULL DEFAULT '',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team can view projects" ON public.projects
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage projects" ON public.projects
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.brochure_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number > 0),
  image_path text NOT NULL,
  page_type text NOT NULL DEFAULT 'overview' CHECK (page_type IN ('cover', 'overview', 'location', 'amenities', 'renders', 'closing')),
  include_in_offer boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, page_number)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.brochure_pages TO authenticated;
GRANT ALL ON public.brochure_pages TO service_role;
ALTER TABLE public.brochure_pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team can view brochure pages" ON public.brochure_pages
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage brochure pages" ON public.brochure_pages
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.building_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  floor_plan_path text,
  specifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.building_types TO authenticated;
GRANT ALL ON public.building_types TO service_role;
ALTER TABLE public.building_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team can view building types" ON public.building_types
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage building types" ON public.building_types
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.buildings (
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
CREATE POLICY "Team can view buildings" ON public.buildings
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage buildings" ON public.buildings
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES public.buildings(id) ON DELETE RESTRICT,
  code text NOT NULL,
  floor text NOT NULL DEFAULT '',
  unit_number text NOT NULL DEFAULT '',
  area numeric(12,2) NOT NULL DEFAULT 0 CHECK (area >= 0),
  bedrooms integer NOT NULL DEFAULT 0 CHECK (bedrooms >= 0),
  finishing text NOT NULL DEFAULT '',
  delivery_period text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold')),
  list_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (list_price >= 0),
  garage_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (garage_price >= 0),
  price_valid_until date,
  maintenance_percent numeric(6,3) NOT NULL DEFAULT 0 CHECK (maintenance_percent >= 0),
  maintenance_base text NOT NULL DEFAULT 'list_plus_garage' CHECK (maintenance_base IN ('list_price', 'list_plus_garage')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.units TO authenticated;
GRANT ALL ON public.units TO service_role;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team can view units" ON public.units
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage units" ON public.units
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.payment_plans (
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
CREATE POLICY "Team can view payment plans" ON public.payment_plans
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Admins manage payment plans" ON public.payment_plans
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.units(id) ON DELETE SET NULL,
  created_by uuid NOT NULL,
  client_name text NOT NULL,
  client_email text NOT NULL DEFAULT '',
  client_phone text NOT NULL DEFAULT '',
  agent_name text NOT NULL DEFAULT '',
  agent_contact text NOT NULL DEFAULT '',
  offer_date date NOT NULL DEFAULT CURRENT_DATE,
  valid_until date NOT NULL,
  note text NOT NULL DEFAULT '',
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until >= offer_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.offers TO authenticated;
GRANT ALL ON public.offers TO service_role;
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team can view offers" ON public.offers
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'));
CREATE POLICY "Team can create offers" ON public.offers
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'))
  );
CREATE POLICY "Admins can remove offers" ON public.offers
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE FUNCTION public.assign_user_role()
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
      RAISE EXCEPTION 'This email does not have an active Unit Offer invitation.';
    END IF;

    UPDATE public.project_invites SET accepted_at = now() WHERE id = invite_id;
  END IF;

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, assigned_role);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_user_role() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER unit_offer_assign_role_after_signup
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.assign_user_role();

CREATE POLICY "Team can view private project assets" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'unit-offer-assets'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'agent'))
  );
CREATE POLICY "Admins upload project assets" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'unit-offer-assets' AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins update project assets" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'unit-offer-assets' AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id = 'unit-offer-assets' AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins remove project assets" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'unit-offer-assets' AND public.has_role(auth.uid(), 'admin'));
