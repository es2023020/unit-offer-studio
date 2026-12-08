#!/usr/bin/env node
/**
 * Compare the workspace the app shows from its local copy with the one it shows
 * from the server, screen by screen.
 *
 * Why: the app can serve its rows from the browser's copy or from the database.
 * The switch is a flag, not a rewrite, so the thing that decides whether it is
 * safe to flip is a picture of the same screens both ways, plus the counts the
 * app itself is holding - 1 project, 11 buildings, 388 units, 9 offers and 31
 * brochure pages for Badya.
 *
 * Usage:
 *   node scripts/compare-workspace.cjs --mode local --out /tmp/compare/local \
 *     --seed /tmp/compare/badya-local.json --expect 1,11,388,9,31
 *   node scripts/compare-workspace.cjs --mode server --out /tmp/compare/server \
 *     --storage /tmp/compare/storage-state.json --expect 1,11,388,9,31 \
 *     --compare-with /tmp/compare/local/counts.json
 *
 * The server run needs a signed-in browser state: save one with
 *   await context.storageState({ path }) after signing in once, and pass it here.
 * Without it the server run screenshots the sign-in screen, which is why it exits
 * non-zero instead of quietly reporting an empty workspace as a match.
 *
 * The local run needs a seed when the workspace under test is not the demo seed:
 * --seed takes a JSON file in the shape the app stores under
 * unit-offer-studio:data:v2, and the run puts it in localStorage before the first
 * page loads. A fresh headless profile has no Badya rows of its own.
 *
 * Counts come from the app's own debug hook, `window.__uosWorkspaceDebug()`,
 * which reports readNow (what the app is serving right now), servingFromServer
 * and the hydration trace - so the numbers are the ones the screens were drawn
 * from, in the shape the app stores, not text scraped off a heading.
 *
 * Exit codes: 0 all checks passed, 2 the server run reached the sign-in screen,
 * 3 the counts do not match --expect, 4 the two runs do not match each other.
 */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
}

const mode = arg("mode", "local");
const base = arg("base", "http://127.0.0.1:3000");
const outDir = arg("out", `/tmp/compare/${mode}`);
const storage = arg("storage", "");
const seed = arg("seed", "");
const expectSpec = arg("expect", "");
const compareWith = arg("compare-with", "");
const sessionKey = "unit-offer-studio:session:v2";
const dataKey = "unit-offer-studio:data:v2";
const sourceKey = "unit-offer-studio:source:v1";
const sessionUser = arg("session-user", "user-admin-001");

const SCREENS = [
  { name: "projects", path: "/app/projects" },
  { name: "units", path: "/app/units" },
  { name: "plans", path: "/app/plans" },
  { name: "offers", path: "/app/offers" },
  { name: "settings", path: "/app/settings" },
];

const COUNT_KEYS = ["projects", "buildings", "units", "offers", "brochurePages"];

function parseExpect(spec) {
  const values = spec.split(",").map((value) => Number(value.trim()));
  if (values.length !== COUNT_KEYS.length || values.some((value) => !Number.isFinite(value))) {
    throw new Error(`--expect wants ${COUNT_KEYS.join(",")} as numbers, got "${spec}"`);
  }
  return Object.fromEntries(COUNT_KEYS.map((key, index) => [key, values[index]]));
}

function pick(counts, keys) {
  if (!counts) return null;
  return Object.fromEntries(keys.map((key) => [key, counts[key] ?? null]));
}

function diffCounts(left, right, keys) {
  return keys.filter((key) => (left?.[key] ?? null) !== (right?.[key] ?? null));
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const expected = expectSpec ? parseExpect(expectSpec) : null;
  const seedData = seed ? JSON.parse(fs.readFileSync(seed, "utf8")) : null;

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    ...(storage ? { storageState: storage } : {}),
  });
  if (!storage) {
    // The local path needs a user for the shell to render at all. This is the demo
    // session the browser path has always used; it is not a server session.
    await context.addInitScript(
      ([keys, session, data, source]) => {
        try {
          window.localStorage.setItem(keys.session, session);
          if (data) window.localStorage.setItem(keys.data, data);
          window.localStorage.setItem(keys.source, source);
        } catch {
          /* nothing to seed */
        }
      },
      [
        { session: sessionKey, data: dataKey, source: sourceKey },
        sessionUser,
        seedData ? JSON.stringify(seedData) : "",
        mode,
      ],
    );
  }

  const page = await context.newPage();
  const counts = {
    mode,
    base,
    seed: seed || null,
    storage: storage || null,
    expected,
    screens: {},
  };
  let lastDebug = null;

  for (const screen of SCREENS) {
    const url = `${base}${screen.path}?workspaceSource=${mode}`;
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    const file = path.join(outDir, `${screen.name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const debug = await page.evaluate(() => {
      const hook = window.__uosWorkspaceDebug;
      return typeof hook === "function" ? hook() : null;
    });
    const text = await page.evaluate(() => document.body.innerText);
    if (debug) lastDebug = debug;
    counts.screens[screen.name] = {
      screenshot: file,
      url,
      servingFromServer: debug?.servingFromServer ?? null,
      hydrated: debug?.hydrated ?? null,
      readNow: pick(debug?.readNow, COUNT_KEYS),
      localCopy: pick(debug?.localCopy, COUNT_KEYS),
      trace: debug?.trace ?? null,
      // The lines the app renders its totals on, kept verbatim so a person can
      // read them next to the screenshot.
      totals: text
        .split("\n")
        .map((line) => line.trim())
        .filter(
          (line) =>
            /^\d+\s/.test(line) || /\b(projects?|units?|offers?|pages?|buildings?)\b/i.test(line),
        )
        .slice(0, 12),
    };
  }
  await browser.close();

  counts.readNow = pick(lastDebug?.readNow, COUNT_KEYS);
  counts.servingFromServer = lastDebug?.servingFromServer ?? null;
  counts.hydrated = lastDebug?.hydrated ?? null;

  const verdicts = { signedIn: true, expected: null, sameAsOtherRun: null, differing: [] };
  const signedOut = Object.values(counts.screens).some((screen) =>
    screen.totals.some((line) => /sign in|please wait/i.test(line)),
  );
  if (mode === "server" && (signedOut || counts.servingFromServer === false)) {
    verdicts.signedIn = false;
  }
  if (expected && counts.readNow) {
    verdicts.differing = diffCounts(counts.readNow, expected, COUNT_KEYS);
    verdicts.expected = verdicts.differing.length === 0;
  }
  if (compareWith) {
    const other = JSON.parse(fs.readFileSync(compareWith, "utf8"));
    const otherCounts = other.readNow ?? null;
    const differing = diffCounts(counts.readNow, otherCounts, COUNT_KEYS);
    verdicts.sameAsOtherRun = differing.length === 0 && Boolean(otherCounts);
    verdicts.otherRun = { counts: otherCounts, differing };
  }
  counts.verdicts = verdicts;
  fs.writeFileSync(path.join(outDir, "counts.json"), JSON.stringify(counts, null, 2));

  console.log(
    JSON.stringify(
      {
        mode,
        readNow: counts.readNow,
        localCopy: pick(lastDebug?.localCopy, COUNT_KEYS),
        servingFromServer: counts.servingFromServer,
        hydrated: counts.hydrated,
        verdicts,
        counts: path.join(outDir, "counts.json"),
      },
      null,
      2,
    ),
  );

  if (!verdicts.signedIn) {
    console.error("The server run did not reach a signed-in workspace: pass --storage with a signed-in state.");
    process.exit(2);
  }
  if (verdicts.expected === false) {
    console.error(`Counts differ from --expect on: ${verdicts.differing.join(", ")}`);
    process.exit(3);
  }
  if (verdicts.sameAsOtherRun === false) {
    console.error(`The two runs differ on: ${verdicts.otherRun.differing.join(", ")}`);
    process.exit(4);
  }
})();
