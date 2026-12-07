import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const appRoleEnum = pgEnum("app_role", ["admin", "director", "finance", "agent", "broker"]);
export const projectStatusEnum = pgEnum("project_status", ["setup", "active", "archived"]);
export const unitStatusEnum = pgEnum("unit_status", ["available", "reserved", "sold"]);
export const offerStatusEnum = pgEnum("offer_status", ["draft", "sent", "accepted", "expired"]);
export const approvalStatusEnum = pgEnum("approval_status", [
  "approved",
  "pending_approval",
  "rejected",
]);

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  website: text("website").notNull().default(""),
  hotline: text("hotline").notNull().default(""),
  defaultOfferValidityDays: integer("default_offer_validity_days").notNull().default(14),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull().default(""),
    role: appRoleEnum("role").notNull().default("agent"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_org_email_uidx").on(table.organizationId, table.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("sessions_token_hash_uidx").on(table.tokenHash)],
);

export const projectInvites = pgTable("project_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: appRoleEnum("role").notNull().default("agent"),
  invitedBy: uuid("invited_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
});

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  developerName: text("developer_name").notNull().default(""),
  location: text("location").notNull().default(""),
  currency: text("currency").notNull().default("USD"),
  status: projectStatusEnum("status").notNull().default("setup"),
  /** Numbered master plan used on Spread 18 (Unit on master plan) */
  masterPlanPath: text("master_plan_path"),
  /** Clean unnumbered master plan used on Spread 06 (Access) */
  unnumberedMasterPlanPath: text("unnumbered_master_plan_path"),
  brochurePdfPath: text("brochure_pdf_path"),
  logoPath: text("logo_path"),
  projectLogoPath: text("project_logo_path"),
  brandColor: text("brand_color").notNull().default("#1A3C34"),
  developerEmail: text("developer_email").notNull().default(""),
  developerPhone: text("developer_phone").notNull().default(""),
  disclaimer: text("disclaimer").notNull().default(""),
  maxStandardDiscountPercent: numeric("max_standard_discount_percent", {
    precision: 6,
    scale: 3,
  })
    .notNull()
    .default("10"),
  vatPercent: numeric("vat_percent", { precision: 6, scale: 3 }).notNull().default("0"),
  registrationFeePercent: numeric("registration_fee_percent", { precision: 6, scale: 3 })
    .notNull()
    .default("0"),
  proposalDossier: jsonb("proposal_dossier").notNull().default({}),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const brochurePages = pgTable(
  "brochure_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    imagePath: text("image_path").notNull(),
    slotKey: text("slot_key"),
    includeInOffer: boolean("include_in_offer").notNull().default(true),
    useStudioLayout: boolean("use_studio_layout").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("brochure_project_page_uidx").on(table.projectId, table.pageNumber)],
);

export const buildingTypes = pgTable(
  "building_types",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    floorPlanPath: text("floor_plan_path"),
    specifications: jsonb("specifications").notNull().default([]),
    terraceArea: numeric("terrace_area", { precision: 10, scale: 2 }),
    dressingRoom: text("dressing_room"),
    bathrooms: integer("bathrooms"),
    roomDimensions: jsonb("room_dimensions").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("building_types_project_name_uidx").on(table.projectId, table.name)],
);

export const buildings = pgTable(
  "buildings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    buildingTypeId: uuid("building_type_id").references(() => buildingTypes.id, {
      onDelete: "set null",
    }),
    code: text("code").notNull(),
    masterPlanX: numeric("master_plan_x", { precision: 5, scale: 2 }),
    masterPlanY: numeric("master_plan_y", { precision: 5, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("buildings_project_code_uidx").on(table.projectId, table.code)],
);

export const units = pgTable(
  "units",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    buildingId: uuid("building_id")
      .notNull()
      .references(() => buildings.id, { onDelete: "restrict" }),
    buildingTypeId: uuid("building_type_id").references(() => buildingTypes.id, {
      onDelete: "set null",
    }),
    floorPlanPath: text("floor_plan_path"),
    code: text("code").notNull(),
    floor: text("floor").notNull().default(""),
    unitNumber: text("unit_number").notNull().default(""),
    area: numeric("area", { precision: 12, scale: 2 }).notNull().default("0"),
    bedrooms: integer("bedrooms").notNull().default(0),
    bathrooms: integer("bathrooms"),
    terraceArea: numeric("terrace_area", { precision: 10, scale: 2 }),
    dressingRoom: text("dressing_room"),
    finishing: text("finishing").notNull().default(""),
    deliveryPeriod: text("delivery_period").notNull().default(""),
    status: unitStatusEnum("status").notNull().default("available"),
    listPrice: numeric("list_price", { precision: 14, scale: 2 }).notNull().default("0"),
    garagePrice: numeric("garage_price", { precision: 14, scale: 2 }).notNull().default("0"),
    priceValidUntil: date("price_valid_until"),
    maintenancePercent: numeric("maintenance_percent", { precision: 6, scale: 3 })
      .notNull()
      .default("0"),
    maintenanceBase: text("maintenance_base").notNull().default("list_plus_garage"),
    maintenanceSource: text("maintenance_source"),
    maintenanceDocument: text("maintenance_document"),
    clubFee: numeric("club_fee", { precision: 14, scale: 2 }),
    clubFeeLabel: text("club_fee_label"),
    basePrice: numeric("base_price", { precision: 14, scale: 2 }),
    finishingPrice: numeric("finishing_price", { precision: 14, scale: 2 }),
    reservedBy: uuid("reserved_by").references(() => users.id, { onDelete: "set null" }),
    reservedUntil: timestamp("reserved_until", { withTimezone: true }),
    reservationNote: text("reservation_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("units_project_code_uidx").on(table.projectId, table.code)],
);

export const paymentPlans = pgTable("payment_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  discountPercent: numeric("discount_percent", { precision: 6, scale: 3 }).notNull().default("0"),
  startDate: date("start_date").notNull(),
  monthsBetweenInstallments: integer("months_between_installments").notNull().default(1),
  scheduleRows: jsonb("schedule_rows").notNull().default([]),
  deliveryMilestone: text("delivery_milestone").notNull().default("On delivery"),
  garageInstallments: integer("garage_installments").notNull().default(1),
  validityStart: date("validity_start"),
  validityEnd: date("validity_end"),
  appliesToUnitIds: jsonb("applies_to_unit_ids").notNull().default([]),
  termsSource: text("terms_source"),
  termsDocument: text("terms_document"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const offers = pgTable(
  "offers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    unitId: uuid("unit_id").references(() => units.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").notNull(),
    offerNumber: text("offer_number").notNull(),
    revision: integer("revision").notNull().default(1),
    parentOfferId: uuid("parent_offer_id"),
    clientName: text("client_name").notNull(),
    clientEmail: text("client_email").notNull().default(""),
    clientPhone: text("client_phone").notNull().default(""),
    agentName: text("agent_name").notNull().default(""),
    agentContact: text("agent_contact").notNull().default(""),
    offerDate: date("offer_date").notNull(),
    validUntil: date("valid_until").notNull(),
    status: offerStatusEnum("status").notNull().default("sent"),
    approvalStatus: approvalStatusEnum("approval_status").notNull().default("approved"),
    printTermsNote: boolean("print_terms_note").notNull().default(false),
    approvedBy: uuid("approved_by"),
    approvalReason: text("approval_reason"),
    note: text("note").notNull().default(""),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("offers_number_uidx").on(table.offerNumber)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    actorId: uuid("actor_id"),
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    details: jsonb("details").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_logs_org_created_idx").on(table.organizationId, table.createdAt)],
);
