// Facts measured from the project itself: when it started, how big it is and how many tokens the agents used.
import { execFileSync } from "node:child_process";
import { closeSync, createReadStream, lstatSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { FOLDER, SKIP, dayIn, listFiles } from "./ledger.mjs";

export const FACTS = ["days", "size", "tokens", "cost", "stack"];
export const factsPath = (root) => join(root, FOLDER, "facts.json");
export function readFacts(root) { try { return JSON.parse(readFileSync(factsPath(root), "utf8")); } catch { return {}; } }

const git = (root, ...args) => { try { return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "ignore"], windowsHide: true }); } catch { return null; } };

// The project's own files. Installed packages, build output and anything git ignores are left out.
export function projectFiles(root) {
  const list = (...options) => git(root, "ls-files", "-z", ...options, "--", ".")?.split("\0").filter((path) => path && !path.startsWith(`${FOLDER}/`));
  const tracked = list("-c");
  // The folder may sit inside someone else's repository, so usual build folders are skipped even when git does not ignore them.
  const fresh = tracked && list("-o", "--exclude-standard").filter((path) => !path.split("/").some((part) => SKIP.has(part)));
  const own = new Set([".claude/settings.local.json", ".codex/hooks.json"].map((path) => join(root, path)));
  return (tracked ? [...new Set([...tracked, ...fresh])].map((path) => join(root, path)) : listFiles(root)).filter((path) => !own.has(path));
}

const LIBRARIES = new Set(["node_modules", ".venv", "venv", "vendor", "bower_components", "Pods"]);
const GENERATED = new Set([".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", ".parcel-cache", ".vercel", "dist", "build", "out", "target", "coverage", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);

// Everything the folder takes up on disk, split into what was made for the project and what the tools around it left there.
function measureSize(root) {
  const own = new Set(projectFiles(root)), parts = { own: 0, generated: 0, libraries: 0, history: 0, other: 0 };
  let files = 0;
  const walk = (folder, kind) => {
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const path = join(folder, entry.name), git = folder === root && entry.name === ".git";
      if (folder === root && entry.name === FOLDER) continue;
      if (entry.isDirectory()) walk(path, git ? "history" : kind ?? (LIBRARIES.has(entry.name) ? "libraries" : GENERATED.has(entry.name) ? "generated" : null));
      else if (entry.isFile()) try {
        const { size } = lstatSync(path), mine = own.has(path);
        parts[mine ? "own" : git ? "history" : kind ?? "other"] += size;
        if (mine) files++;
      } catch { /* deleted meanwhile */ }
    }
  };
  walk(root, null);
  return { bytes: Object.values(parts).reduce((sum, size) => sum + size, 0), files, parts };
}

const jsonl = (folder) => { try { return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl")).map((entry) => join(entry.parentPath ?? entry.path, entry.name)); } catch { return []; } };
const number = (value) => Number.isFinite(value) ? value : 0;

const PRICES = JSON.parse(readFileSync(new URL("../assets/prices.json", import.meta.url), "utf8"));
const priceOf = (model) => PRICES.models[model] ?? PRICES.models[model.replace(/\[.*\]$/u, "").replace(/-\d{8}$|-\d{4}-\d{2}-\d{2}$/u, "")];

// Tokens per model, in the order the price list uses: [input, short cache write, long cache write, cached input, output].
function addUsage(models, model, counts, { fast = false } = {}) {
  const limit = priceOf(model)?.longOver, long = limit && counts[0] + counts[1] + counts[2] + counts[3] > limit;
  const key = `${model}${long ? "|long" : ""}${fast ? "|fast" : ""}`;
  models[key] = (models[key] ?? [0, 0, 0, 0, 0]).map((total, index) => total + counts[index]);
}

async function claudeUsage(home, root) {
  const base = process.env.PROVENBAR_HOME ? join(home, ".claude") : process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  const folder = join(base, "projects", root.replace(/[^a-z0-9]/giu, "-")), found = {}, counted = new Set();
  // Oldest first: a resumed session repeats earlier messages, and each one must count once.
  for (const path of jsonl(folder).sort((a, b) => statSync(a).birthtimeMs - statSync(b).birthtimeMs)) {
    const messages = new Map();
    for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
      if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const { id, usage, model } = entry.message ?? {};
      if (entry.type === "assistant" && id && usage && !counted.has(id)) messages.set(id, { usage, model: String(model ?? "unknown"), at: entry.timestamp });
    }
    const models = {};
    let since = null;
    for (const [id, { usage, model, at }] of messages) {
      counted.add(id);
      const long = number(usage.cache_creation?.ephemeral_1h_input_tokens);
      const counts = [number(usage.input_tokens), Math.max(0, number(usage.cache_creation_input_tokens) - long), long, number(usage.cache_read_input_tokens), number(usage.output_tokens)];
      if (!counts.some(Boolean)) continue;
      addUsage(models, model, counts, { fast: usage.speed === "fast" });
      if (at && (!since || at < since)) since = at;
    }
    if (since || Object.keys(models).length) found[`claude/${relative(folder, path).split(sep).join("/")}`] = { ...totals(models), since, models };
  }
  return found;
}
const totals = (models) => ({ processed: Object.values(models).flat().reduce((sum, count) => sum + count, 0), written: Object.values(models).reduce((sum, counts) => sum + counts[4], 0) });

function* linesFrom(path) {
  const file = openSync(path, "r"), chunk = Buffer.alloc(1 << 20);
  try {
    let parts = [];
    for (let size; (size = readSync(file, chunk, 0, chunk.length, null));) {
      let from = 0;
      for (let end; (end = chunk.subarray(0, size).indexOf(10, from)) >= 0; from = end + 1) {
        yield parts.length ? Buffer.concat([...parts, chunk.subarray(from, end)]) : chunk.subarray(from, end);
        parts = [];
      }
      if (from < size) parts.push(Buffer.from(chunk.subarray(from, size)));
    }
    if (parts.length) yield Buffer.concat(parts);
  } finally { closeSync(file); }
}

function codexUsage(home, root) {
  const base = process.env.PROVENBAR_HOME ? join(home, ".codex") : process.env.CODEX_HOME || join(home, ".codex"), found = {};
  const plain = (path) => { const value = path.replace(/^\\\\\?\\/u, "").replaceAll("\\", "/").replace(/\/$/u, ""); return process.platform === "win32" ? value.toLowerCase() : value; };
  const here = plain(root), fields = ["input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens"];
  for (const folder of ["sessions", "archived_sessions"]) for (const path of jsonl(join(base, folder))) {
    let session = null, model = "unknown", before = null;
    const models = {};
    for (const line of linesFrom(path)) {
      if (!session) {
        try { session = JSON.parse(line.toString("utf8")).payload; } catch { break; }
        const cwd = typeof session?.cwd === "string" ? plain(session.cwd) : "";
        if (cwd !== here && !cwd.startsWith(`${here}/`)) break;
        continue;
      }
      // Lines can be megabytes long, so only the two useful kinds are read in full.
      const start = line.toString("latin1", 0, 300), turn = start.includes('"turn_context"');
      if (!turn && !start.includes('"token_count"')) continue;
      let payload;
      try { payload = JSON.parse(line.toString("utf8")).payload; } catch { continue; }
      if (turn) { model = payload?.model ?? model; continue; }
      const total = payload?.info?.total_token_usage, last = payload?.info?.last_token_usage;
      if (!total) continue;
      // The log keeps a running total. A forked session starts with its parent's total, which is already counted there.
      before ??= Object.fromEntries(fields.map((field) => [field, Math.max(0, number(total[field]) - number(last?.[field]))]));
      const [input, cached, write, output] = fields.map((field) => Math.max(0, number(total[field]) - number(before[field])));
      if (input || output) addUsage(models, model, [Math.max(0, input - cached - write), write, 0, cached, output]);
      before = total;
    }
    if (Object.keys(models).length) found[`codex/${session.id}`] = { ...totals(models), since: session.timestamp ?? null, models };
  }
  return found;
}

// What the same tokens would cost at the public price per token. Most people pay a subscription instead, so this is a value, not a bill.
function describeModels(sessions) {
  const models = new Map();
  let unknown = 0;
  for (const session of sessions) {
    const known = Object.entries(session.models ?? {});
    if (!known.length) unknown += session.processed;
    for (const [key, counts] of known) {
      const [id, ...kinds] = key.split("|"), price = priceOf(id), name = price?.name ?? id;
      const entry = models.get(name) ?? { name, tokens: 0, reread: 0, cost: price ? 0 : null };
      const rates = kinds.includes("long") ? price?.long : price?.rates;
      entry.tokens += counts.reduce((sum, count) => sum + count, 0);
      entry.reread += counts[3];
      // Fast mode costs twice the normal rate on every model that offers it.
      if (rates) entry.cost += counts.reduce((sum, count, index) => sum + count * rates[index], 0) / 1e6 * (kinds.includes("fast") ? 2 : 1);
      models.set(name, entry);
    }
  }
  if (unknown) models.set("", { name: "Older sessions", tokens: unknown, reread: 0, cost: null });
  return [...models.values()].sort((a, b) => b.tokens - a.tokens);
}

export async function refreshFacts(root, ledger) {
  // The ledger normally sits in the project it measures. project.folder points elsewhere when it does not.
  const source = ledger.project.folder ?? root;
  const home = process.env.PROVENBAR_HOME || homedir(), known = readFacts(root).sessions ?? {};
  const seen = { ...(await claudeUsage(home, source)), ...codexUsage(home, source) };
  // Both tools delete old sessions, so a total that was counted once is kept.
  const sessions = { ...known };
  for (const [id, now] of Object.entries(seen)) if (!known[id] || now.processed >= known[id].processed) sessions[id] = now;
  const roots = git(source, "log", "--format=%cI", "--", ".")?.trim().split("\n").filter(Boolean) ?? [];
  const dates = [...roots, ...ledger.items.map((item) => item.addedAt)].map((date) => new Date(date)).filter((date) => !Number.isNaN(date.getTime()));
  const facts = { started: dates.length ? dayIn(ledger.project.timezone, new Date(Math.min(...dates))) : null, size: measureSize(source), sessions };
  const text = `${JSON.stringify(facts, null, 1)}\n`, path = factsPath(root);
  let old = ""; try { old = readFileSync(path, "utf8"); } catch { /* first time */ }
  if (old !== text) { const temporary = `${path}.${process.pid}.tmp`; writeFileSync(temporary, text); renameSync(temporary, path); }
  return facts;
}

export function describeFacts(root, ledger, { full, now }) {
  const facts = readFacts(root), { project } = ledger, hidden = full ? [] : project.hide ?? [], result = {};
  const started = project.started ?? facts.started, today = dayIn(project.timezone, now);
  if (started && started <= today && !hidden.includes("days")) result.days = { started, count: Math.round((Date.parse(today) - Date.parse(started)) / 86400000) + 1 };
  if (facts.size?.files && !hidden.includes("size")) result.size = facts.size;
  const sessions = Object.values(facts.sessions ?? {});
  if (sessions.length && !hidden.includes("tokens")) {
    const since = sessions.map((session) => session.since).filter(Boolean).sort()[0];
    result.tokens = { processed: sessions.reduce((sum, session) => sum + session.processed, 0), written: sessions.reduce((sum, session) => sum + session.written, 0), since: since ? dayIn(project.timezone, new Date(since)) : null };
    // Money is private until the user decides otherwise.
    const priced = full || project.show?.includes("cost"), models = describeModels(sessions);
    result.tokens.models = priced ? models : models.map(({ cost, ...model }) => model);
    if (priced) result.tokens.prices = PRICES.checked;
  }
  if (project.stack?.length && !hidden.includes("stack")) result.stack = project.stack;
  return result;
}
