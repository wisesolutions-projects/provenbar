// The ledger: one JSON file per project, plus the rules that turn it into a score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export const FOLDER = ".provenbar";
export const SIZES = { s: 1, m: 2, l: 4 };
export const DEFAULT_STAGES = [
  { id: "planned", name: "Planned", credit: 0, proof: "none" },
  { id: "building", name: "Being built", credit: 15, proof: "none" },
  { id: "built", name: "Built", credit: 40, proof: "none" },
  { id: "tested", name: "Tested", credit: 60, proof: "evidence" },
  { id: "live", name: "Working for real", credit: 85, proof: "evidence" },
  { id: "accepted", name: "Accepted", credit: 100, proof: "person" },
];
export const DEFAULT_THEME = { sky: "#e6eaea", paper: "#ffffff", ink: "#1b2b36", accent: "#2b5876" };
const LOG_LIMIT = 300;

export class LedgerError extends Error {}
const fail = (message) => { throw new LedgerError(message); };

export function findRoot(start = process.cwd()) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, FOLDER, "progress.json"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

export const ledgerPath = (root) => join(root, FOLDER, "progress.json");

export function newLedger({ name, client = "", about = "", timezone }) {
  return {
    version: 1,
    project: { name, client, about, timezone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone },
    theme: { ...DEFAULT_THEME },
    stages: DEFAULT_STAGES.map((stage) => ({ ...stage })),
    areas: [], items: [], baseline: null, log: [], history: [],
  };
}

export function validate(ledger) {
  const text = (value) => typeof value === "string" && value.trim() !== "";
  if (ledger?.version !== 1) fail("progress.json is not a version 1 ledger.");
  if (!text(ledger.project?.name)) fail("The project needs a name.");
  try { new Intl.DateTimeFormat("en", { timeZone: ledger.project.timezone }); } catch { fail(`Unknown timezone "${ledger.project.timezone}".`); }
  if (ledger.project.started !== undefined && !/^\d{4}-\d{2}-\d{2}$/u.test(ledger.project.started)) fail("project.started must look like 2026-08-14.");
  if (ledger.project.stack?.some((entry) => !text(entry?.name) || typeof entry.use !== "string")) fail("Every stack entry needs a name and a use.");
  if (ledger.scope !== undefined && (!text(ledger.scope?.plan) || !Array.isArray(ledger.scope.files))) fail("The scope check is damaged. Run \"provenbar scope\" again.");
  for (const key of ["stages", "areas", "items", "log", "history"]) if (!Array.isArray(ledger[key])) fail(`"${key}" must be a list.`);
  for (const key of Object.keys(DEFAULT_THEME)) if (!/^#[0-9a-f]{6}$/iu.test(ledger.theme?.[key] ?? "")) fail(`theme.${key} must be a colour like #1d2a44.`);
  const { stages } = ledger;
  if (stages.length < 2 || stages[0].credit !== 0 || stages.at(-1).credit !== 100) fail("Stages must start at 0 credit and end at 100.");
  stages.forEach((stage, index) => {
    if (!text(stage.id) || !text(stage.name)) fail("Every stage needs an id and a name.");
    if (index && !(stage.credit > stages[index - 1].credit)) fail("Each stage must be worth more than the one before it.");
    if (!["none", "evidence", "person"].includes(stage.proof)) fail(`Stage "${stage.id}" has an unknown proof rule.`);
  });
  const unique = (list, what) => {
    const seen = new Set();
    for (const { id } of list) {
      if (!text(id)) fail(`Every ${what} needs an id.`);
      if (seen.has(id)) fail(`Two ${what}s share the id "${id}".`);
      seen.add(id);
    }
    return seen;
  };
  const stageIds = unique(stages, "stage"), areaIds = unique(ledger.areas, "area");
  unique(ledger.items, "item");
  for (const area of ledger.areas) if (!text(area.title)) fail(`Area "${area.id}" needs a title.`);
  for (const item of ledger.items) {
    if (!text(item.title)) fail(`Item "${item.id}" needs a title.`);
    if (!areaIds.has(item.area)) fail(`Item "${item.id}" points to an unknown area "${item.area}".`);
    if (!stageIds.has(item.stage)) fail(`Item "${item.id}" has an unknown stage "${item.stage}".`);
    if (!Object.hasOwn(SIZES, item.size)) fail(`Item "${item.id}" needs size s, m or l.`);
    if (!Array.isArray(item.proof) || !Array.isArray(item.files)) fail(`Item "${item.id}" needs "proof" and "files" lists.`);
  }
  return ledger;
}

export function readLedger(root) {
  let raw;
  try { raw = readFileSync(ledgerPath(root), "utf8"); } catch { fail(`No ${FOLDER}/progress.json in ${root}. Run "provenbar init" first.`); }
  let parsed;
  try { parsed = JSON.parse(raw); } catch (error) { fail(`progress.json is not valid JSON: ${error.message}`); }
  validate(parsed);
  sources.set(parsed, { root, at: 0, known: new Map() });
  return parsed;
}

// Which folder a ledger came from, so its proof can be compared with the files as they are now.
const sources = new WeakMap();
function filesNow(ledger, files) {
  const source = sources.get(ledger);
  if (!source || !files.length) return null;
  if (Date.now() - source.at > 500) { source.at = Date.now(); source.known.clear(); }
  const key = files.join("\0");
  if (!source.known.has(key)) source.known.set(key, fingerprint(source.root, files));
  return source.known.get(key);
}

// One item, log entry or proof per line keeps git diffs readable.
function stringify(ledger) {
  const lines = Object.entries(ledger).map(([key, value]) => Array.isArray(value) && value.length
    ? `  ${JSON.stringify(key)}: [\n${value.map((entry) => `    ${JSON.stringify(entry)}`).join(",\n")}\n  ]`
    : `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `{\n${lines.join(",\n")}\n}\n`;
}

export function writeLedger(root, ledger) {
  validate(ledger);
  const path = ledgerPath(root), temporary = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(temporary, stringify(ledger));
  for (let attempt = 0; ; attempt++) {
    // Windows refuses the swap for a moment while another process is reading the file.
    try { renameSync(temporary, path); return; } catch (error) {
      if (attempt >= 20 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) { rmSync(temporary, { force: true }); throw error; }
      pause(25);
    }
  }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Several agents may update one project at once, so every change is read, applied and saved under a lock.
export function update(root, change, now = new Date()) {
  const lock = join(root, FOLDER, ".lock");
  for (let attempt = 0; ; attempt++) {
    try { mkdirSync(lock); break; } catch (error) {
      if (!["EEXIST", "EPERM", "EACCES"].includes(error.code)) throw error;
      try { if (Date.now() - statSync(lock).mtimeMs > 30000) { rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
      if (attempt > 400) fail("Another process is still updating the ledger. Try again in a moment.");
      pause(25);
    }
  }
  try {
    const ledger = readLedger(root);
    const result = change(ledger, now.toISOString());
    recordHistory(ledger, now);
    ledger.log = ledger.log.slice(-LOG_LIMIT);
    writeLedger(root, ledger);
    return result;
  } finally { rmSync(lock, { recursive: true, force: true }); }
}

export const stageIndex = (ledger, id) => ledger.stages.findIndex((stage) => stage.id === id);

export const proofFor = (item, stage) =>
  item.proof.findLast((proof) => !proof.void && proof.stage === stage.id && (stage.proof !== "person" || proof.kind === "person"));

function holds(ledger, item, stage) {
  const proof = proofFor(item, stage);
  if (!proof) return false;
  const now = proof.files ? filesNow(ledger, item.files) : null;
  if (!now || proof.files === now) return true;
  // A person's yes survives later changes to the code once a check has passed on the changed version.
  return stage.proof === "person" && item.proof.some((other) => !other.void && other.kind !== "person" && other.files === now);
}

function highest(ledger, item, counts) {
  let index = stageIndex(ledger, item.stage);
  while (index > 0 && ledger.stages[index].proof !== "none" && !counts(ledger, item, ledger.stages[index])) index--;
  return index;
}

// The rule everything rests on: a claimed stage counts only while its proof exists and matches the files as they are now.
export const provenStage = (ledger, item) => highest(ledger, item, holds);
export const recordedStage = (ledger, item) => highest(ledger, item, (_, entry, stage) => Boolean(proofFor(entry, stage)));

// What the plan looked like when it was compared with the brief. Any added or dropped item, or an edited brief, makes that out of date.
const planOf = (ledger) => createHash("sha256").update(JSON.stringify(activeItems(ledger).map((item) => [item.id, item.title]).sort())).digest("hex").slice(0, 20);
export const describePlan = (ledger, files) => { const covered = filesNow(ledger, files); return { plan: planOf(ledger), files, ...(covered ? { covered } : {}) }; };
export function planChecked(ledger) {
  const { scope } = ledger;
  return Boolean(scope && scope.plan === planOf(ledger) && (!scope.files.length || filesNow(ledger, scope.files) === (scope.covered ?? null)));
}
export const isFinished = (ledger) => Boolean(ledger.finished && ledger.finished.plan === planOf(ledger) && planChecked(ledger));

export const activeItems = (ledger) => ledger.items.filter((item) => !item.dropped);

export function score(ledger, given) {
  const items = given ?? activeItems(ledger);
  let earned = 0, possible = 0;
  for (const item of items) {
    earned += SIZES[item.size] * ledger.stages[provenStage(ledger, item)].credit;
    possible += SIZES[item.size];
  }
  // Rounded down. The whole project also stays at 99% until the plan was checked against the brief and a person closed it.
  const result = possible ? Math.floor(10 * earned / possible) / 10 : 0;
  return result === 100 && !given && !isFinished(ledger) ? 99 : result;
}

export function dayIn(timezone, date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function recordHistory(ledger, now) {
  const items = activeItems(ledger);
  if (!items.length) return;
  const day = dayIn(ledger.project.timezone, now);
  const entry = { day, score: score(ledger), accepted: items.filter((item) => provenStage(ledger, item) === ledger.stages.length - 1).length, items: items.length };
  if (ledger.history.at(-1)?.day === day) ledger.history[ledger.history.length - 1] = entry;
  else ledger.history.push(entry);
}

export const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "coverage", "__pycache__", ".venv", FOLDER]);
const hashes = new Map();

function hashFile(path) {
  const { mtimeMs, size } = statSync(path);
  const known = hashes.get(path);
  if (known?.mtimeMs === mtimeMs && known.size === size) return known.hash;
  // Carriage returns are ignored so Windows and Linux checkouts agree.
  const hash = createHash("sha256").update(readFileSync(path).filter((byte) => byte !== 13)).digest("hex");
  hashes.set(path, { mtimeMs, size, hash });
  return hash;
}

export function listFiles(path) {
  let info;
  try { info = statSync(path); } catch { return []; }
  if (info.isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).filter((entry) => !SKIP.has(entry.name))
    .flatMap((entry) => entry.isDirectory() ? listFiles(join(path, entry.name)) : entry.isFile() ? [join(path, entry.name)] : []);
}

export function insideRoot(root, path) {
  const inside = relative(root, resolve(root, path));
  if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || resolve(inside) === inside) fail(`"${path}" is not inside the project.`);
  return inside.split(sep).join("/");
}

export function fingerprint(root, files) {
  if (!files.length) return null;
  const hash = createHash("sha256");
  for (const file of files.flatMap((entry) => listFiles(join(root, entry))).sort()) hash.update(`${relative(root, file).split(sep).join("/")}\0${hashFile(file)}\n`);
  return hash.digest("hex").slice(0, 20);
}

// Proof goes out of date when the files it covered have changed since, and then its credit is gone until it is checked again.
export const isStale = (ledger, item) => provenStage(ledger, item) < recordedStage(ledger, item);
