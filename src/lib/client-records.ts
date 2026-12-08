/**
 * The people offers are made for.
 *
 * A repeat buyer's name, email and phone were retyped on every offer, and a typo
 * in one of them was invisible until the client did not receive anything. The
 * records live in the project's proposal dossier (jsonb, no schema change), and
 * the project's own past offers seed the list, so the picker is useful on the
 * first day without anyone importing anything.
 */
export type ClientRecord = {
  id: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
};

export type ClientSource = {
  client_name?: string | null;
  client_email?: string | null;
  client_phone?: string | null;
};

export type DossierWithClients = unknown;

/** A stable id, so the same person is one row however they were typed. */
export function clientRecordId(record: Pick<ClientRecord, "name" | "email" | "phone">): string {
  const email = record.email.trim().toLowerCase();
  if (email) return `email:${email}`;
  const digits = record.phone.replace(/[^\d]/g, "");
  if (digits) return `phone:${digits}`;
  const name = record.name.trim().toLowerCase().replace(/\s+/g, " ");
  return `name:${name}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normaliseClientRecords(source: DossierWithClients): ClientRecord[] {
  const raw = (source as { client_records?: unknown } | null | undefined)?.client_records;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const records: ClientRecord[] = [];
  for (const item of raw) {
    const row = (item ?? {}) as Record<string, unknown>;
    const record: ClientRecord = {
      id: text(row["id"]),
      name: text(row["name"]),
      email: text(row["email"]),
      phone: text(row["phone"]),
      notes: text(row["notes"]),
    };
    if (!record.name && !record.email && !record.phone) continue;
    const id = record.id || clientRecordId(record);
    if (seen.has(id)) continue;
    seen.add(id);
    records.push({ ...record, id });
  }
  return records;
}

/** The clients this project's offers were already made for. */
export function clientsFromOffers(offers: ClientSource[]): ClientRecord[] {
  const seen = new Set<string>();
  const records: ClientRecord[] = [];
  for (const offer of offers) {
    const record: ClientRecord = {
      id: "",
      name: text(offer.client_name),
      email: text(offer.client_email),
      phone: text(offer.client_phone),
      notes: "",
    };
    if (!record.name && !record.email && !record.phone) continue;
    const id = clientRecordId(record);
    if (seen.has(id)) continue;
    seen.add(id);
    records.push({ ...record, id });
  }
  return records;
}

/** Saved records first, then the people the offers already name, one row each. */
export function clientChoices(
  dossier: DossierWithClients,
  offers: ClientSource[],
): ClientRecord[] {
  const saved = normaliseClientRecords(dossier);
  const seen = new Set(saved.map((record) => record.id));
  const derived = clientsFromOffers(offers).filter((record) => !seen.has(record.id));
  return [...saved, ...derived].sort((a, b) => a.name.localeCompare(b.name));
}

/** The dossier with this client kept: a saved record wins over a derived one. */
export function withClientRecord(
  dossier: DossierWithClients,
  record: { name?: string; email?: string; phone?: string; notes?: string },
): { client_records: ClientRecord[] } {
  const name = text(record.name);
  const email = text(record.email);
  const phone = text(record.phone);
  const records = normaliseClientRecords(dossier);
  if (!name && !email && !phone) return { client_records: records };
  const id = clientRecordId({ name, email, phone });
  const existing = records.find((item) => item.id === id);
  const merged: ClientRecord = {
    id,
    name: name || existing?.name || "",
    email: email || existing?.email || "",
    phone: phone || existing?.phone || "",
    notes: text(record.notes) || existing?.notes || "",
  };
  const next = existing
    ? records.map((item) => (item.id === id ? merged : item))
    : [...records, merged];
  return { client_records: next };
}

/**
 * The saved client whose details are exactly what is in the form, if any.
 *
 * The picker's own control shows the person it filled in, and goes back to its
 * placeholder the moment the fields stop matching a saved record, so it never
 * names a client who is not the one about to be printed on the offer.
 */
export function matchedClientChoice(
  choices: ClientRecord[],
  fields: { name: string; email: string; phone: string },
): ClientRecord | undefined {
  const name = fields.name.trim();
  const email = fields.email.trim();
  const phone = fields.phone.trim();
  if (!name && !email && !phone) return undefined;
  return choices.find(
    (record) =>
      record.name.trim() === name &&
      record.email.trim() === email &&
      record.phone.trim() === phone,
  );
}


export type ProjectWithClients = { id?: string; proposal_dossier?: unknown };

type OfferWithProject = ClientSource & { project_id?: string };

function normalisedName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Every client the workspace knows, across projects, once each.
 *
 * The records are kept per project, so a buyer introduced in one project was
 * invisible in the next and had to be typed again. This reads them all: the saved
 * records of every project first, then the people every project's offers name. A
 * person typed twice in two projects comes back once - matched by email, by phone,
 * or by name when the other record does not contradict it, and the blanks filled in
 * from whichever copy knows them.
 */
export function clientChoicesAcrossProjects(
  projects: ProjectWithClients[],
  offers: OfferWithProject[],
): ClientRecord[] {
  const candidates: ClientRecord[] = [];
  for (const project of projects) candidates.push(...normaliseClientRecords(project?.proposal_dossier));
  for (const offer of offers) candidates.push(...clientsFromOffers([offer]));

  const byId = new Map<string, ClientRecord>();
  for (const record of candidates) {
    const existing = byId.get(record.id);
    if (!existing) {
      byId.set(record.id, { ...record });
      continue;
    }
    byId.set(record.id, {
      ...existing,
      name: existing.name || record.name,
      email: existing.email || record.email,
      phone: existing.phone || record.phone,
      notes: existing.notes || record.notes,
    });
  }

  const merged: ClientRecord[] = [];
  for (const record of byId.values()) {
    const name = normalisedName(record.name);
    const twin = name
      ? merged.find(
          (item) =>
            normalisedName(item.name) === name &&
            (!item.email || !record.email || item.email.toLowerCase() === record.email.toLowerCase()) &&
            (!item.phone || !record.phone || item.phone.replace(/\D/g, "") === record.phone.replace(/\D/g, "")),
        )
      : undefined;
    if (!twin) {
      merged.push({ ...record });
      continue;
    }
    twin.email = twin.email || record.email;
    twin.phone = twin.phone || record.phone;
    twin.notes = twin.notes || record.notes;
  }

  return merged.sort((a, b) => a.name.localeCompare(b.name));
}
