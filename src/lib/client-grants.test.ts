// @vitest-environment node
/**
 * Every table the browser reads must be readable by the authenticated role.
 *
 * A query to a table without a grant does not fail quietly: Supabase answers 42501
 * "permission denied", and because hydration runs its queries in one Promise.all,
 * that one refusal takes down the whole batch. That is what happened when roles
 * moved to memberships and the tenancy migration revoked user_roles: signing in
 * succeeded, hydration failed, and the app sat on "Please wait..." forever.
 *
 * This test reads the grants out of the migration SQL and checks them against the
 * tables the client code actually queries, so the next table that loses its grant
 * (or the next query that targets a table without one) fails here instead of in
 * someone's browser.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, files);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry)) continue;
    if (/\.server\.(ts|tsx)$/.test(entry)) continue;
    files.push(full);
  }
  return files;
}

/** Tables the browser queries with `.from("table")`. */
function clientTables(): Map<string, string[]> {
  const tables = new Map<string, string[]>();
  for (const file of walk(join(ROOT, "src"))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\.from\("([a-z_]+)"\)/g)) {
      const table = match[1]!;
      const relative = file.slice(ROOT.length + 1);
      tables.set(table, [...(tables.get(table) ?? []), relative]);
    }
  }
  return tables;
}

type Grants = {
  select: Set<string>;
  insert: Set<string>;
  update: Set<string>;
  delete: Set<string>;
};

/** What authenticated may do, per table, across the migrations in file order. */
function authenticatedGrants(): Grants {
  const dir = join(ROOT, "supabase", "migrations");
  const grants: Grants = {
    select: new Set(),
    insert: new Set(),
    update: new Set(),
    delete: new Set(),
  };
  const apply = (privileges: string, table: string, allow: boolean) => {
    const list = privileges.toLowerCase();
    const every = list.includes("all");
    for (const kind of ["select", "insert", "update", "delete"] as const) {
      if (!every && !list.includes(kind)) continue;
      if (allow) grants[kind].add(table);
      else grants[kind].delete(table);
    }
  };
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const match of sql.matchAll(
      /grant\s+([a-z, ]+?)\s+on\s+public\.([a-z_]+)\s+to\s+([a-z_, ]+)/gi,
    )) {
      if (!/\bauthenticated\b/.test(match[3]!.toLowerCase())) continue;
      apply(match[1]!, match[2]!.toLowerCase(), true);
    }
    for (const match of sql.matchAll(
      /revoke\s+([a-z, ]+?)\s+on\s+public\.([a-z_]+)\s+from\s+([a-z_, ]+)/gi,
    )) {
      if (!/\bauthenticated\b/.test(match[3]!.toLowerCase())) continue;
      apply(match[1]!, match[2]!.toLowerCase(), false);
    }
  }
  return grants;
}

/** Tables the browser writes to directly, by any verb. */
function clientInserts(): Map<string, string[]> {
  const tables = new Map<string, string[]>();
  for (const file of walk(join(ROOT, "src"))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(
      /\.from\("([a-z_]+)"\)[\s\S]{0,80}?\.(insert|upsert|update|delete)\(/g,
    )) {
      const table = match[1]!;
      tables.set(table, [...(tables.get(table) ?? []), file.slice(ROOT.length + 1)]);
    }
  }
  return tables;
}

/**
 * Writes the browser still makes that the database refuses. Empty on purpose: the
 * last entry was audit_logs, whose INSERT the tenancy migration revoked, and the
 * browser no longer writes it - the audit row is written by the server route that
 * performs the action. If something is added here it must be a reported failure,
 * not a permitted exception.
 */
const KNOWN_REFUSED_WRITES = new Set<string>();

describe("the tables the browser queries", () => {
  const tables = clientTables();
  const grants = authenticatedGrants();

  it("finds the queries it is meant to check", () => {
    expect(tables.size).toBeGreaterThanOrEqual(8);
    expect([...tables.keys()]).toContain("projects");
    expect(grants.select.size).toBeGreaterThanOrEqual(8);
  });

  it("never queries a table the authenticated role cannot select from", () => {
    const unreadable = [...tables.entries()]
      .filter(([table]) => !grants.select.has(table))
      .map(([table, files]) => `${table} (queried in ${[...new Set(files)].join(", ")})`);
    expect(unreadable).toEqual([]);
  });

  it("does not query user_roles, which is revoked from authenticated", () => {
    // The exact query that broke sign-in: revoked in the tenancy migration and
    // still queried by hydration, so one 403 took the whole batch down.
    expect(grants.select.has("user_roles")).toBe(false);
    expect(tables.has("user_roles")).toBe(false);
  });

  it("writes only to tables the authenticated role may insert into", () => {
    const refused = [...clientInserts().keys()].filter(
      (table) => !grants.insert.has(table) && !KNOWN_REFUSED_WRITES.has(table),
    );
    expect(refused).toEqual([]);
  });

  it("leaves the browser no way to write the content tables", () => {
    // The other half of the same change: the routes write as the service role, so
    // the authenticated role must hold no write grant at all. If a grant creeps
    // back, a browser can write rows the API was supposed to own.
    const content = [
      "projects",
      "brochure_pages",
      "building_types",
      "buildings",
      "units",
      "project_documents",
      "payment_plans",
      "offers",
      "audit_logs",
      "memberships",
      "project_invites",
      "companies",
    ];
    const stillWritable = content.filter(
      (table) =>
        grants.insert.has(table) || grants.update.has(table) || grants.delete.has(table),
    );
    expect(stillWritable).toEqual([]);
    // And every one of them is still readable, or hydration breaks.
    expect(content.filter((table) => !grants.select.has(table))).toEqual([]);
  });

  it("has no refused writes left, and none for audit_logs", () => {
    // The audit row is the server's job now, so nothing the browser writes is
    // refused. A new entry here means a write we know fails.
    expect([...KNOWN_REFUSED_WRITES]).toEqual([]);
    expect(grants.insert.has("audit_logs")).toBe(false);
    expect(clientInserts().has("audit_logs")).toBe(false);
  });
});
