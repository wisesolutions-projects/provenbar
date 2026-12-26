// Runs at the start of a session and at the end of every turn. Outside a tracked project it does nothing.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { projectFiles } from "./facts.mjs";
import { activeItems, findRoot, isStale, ledgerPath, planChecked, provenStage, readLedger, score } from "./ledger.mjs";

const QUIET_MS = 10 * 60000;

// Files saved after the progress page was last updated, newest first.
export function changedSince(root, time) {
  return projectFiles(root).flatMap((path) => { try { const { mtimeMs } = statSync(path); return mtimeMs > time ? [{ path: relative(root, path).split(sep).join("/"), mtimeMs }] : []; } catch { return []; } })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function onSessionStart(root, command) {
  const ledger = readLedger(root), items = activeItems(ledger), open = items.filter((item) => { const index = provenStage(ledger, item); return index > 0 && index < ledger.stages.length - 1; });
  const stale = items.filter((item) => isStale(ledger, item));
  return [
    `This project is tracked with Provenbar: ${ledger.project.name} is at ${Math.floor(score(ledger))}%. Keep it current as you work, following the provenbar skill.`,
    `Command: ${command} <start|built|prove|add|wait|note|status|help>`,
    open.length ? `Under way: ${open.slice(0, 8).map((item) => `${item.id} "${item.title}" (${ledger.stages[provenStage(ledger, item)].name})`).join("; ")}${open.length > 8 ? `; and ${open.length - 8} more` : ""}.` : "",
    stale.length ? `Changed since last checked, so they lost credit until proven again: ${stale.slice(0, 8).map((item) => item.id).join(", ")}.` : "",
    planChecked(ledger) ? "" : "The plan has not been compared with the brief since it last changed. Do that, add what is missing, then run the scope command.",
  ].filter(Boolean).join("\n");
}

// What this session has already been told, so that it is not told twice.
function memoryOf(root, session) {
  const folder = join(tmpdir(), "provenbar"), path = join(folder, createHash("sha256").update(`${session}\0${root}`).digest("hex").slice(0, 24));
  let known = null;
  try { known = JSON.parse(readFileSync(path, "utf8")); } catch { /* new session */ }
  return { known, save: (value) => { mkdirSync(folder, { recursive: true }); writeFileSync(path, JSON.stringify(value)); } };
}

export function onStop(root, command, session, now = Date.now()) {
  const updated = statSync(ledgerPath(root)).mtimeMs, memory = memoryOf(root, session), { since = 0, reminded = 0 } = memory.known ?? {};
  // One reminder per batch of work: silence for ten minutes, then only if something new was saved.
  if (now - reminded < QUIET_MS) return null;
  const changed = changedSince(root, Math.max(updated, reminded, since));
  if (!changed.length) return null;
  memory.save({ since, reminded: now });
  return [
    `Provenbar: ${changed.length} project file${changed.length === 1 ? " was" : "s were"} saved after the progress page was last updated (${changed.slice(0, 5).map((file) => file.path).join(", ")}${changed.length > 5 ? ", ..." : ""}).`,
    "If your work moved an item, record it now with start, built, or prove with a check that really exercises it. If you found new work, add it.",
    "If nothing moved, or the files are not yours, change nothing. Then finish, repeating your last answer to the user if they still need it. Never record progress just to answer this reminder, and never use accept without the person's clear yes.",
    `Command: ${command} help`,
  ].join("\n");
}

export function runHook(event, input, command) {
  if (process.env.PROVENBAR_HOOKS === "off" || (event === "stop" && input.stop_hook_active)) return null;
  const root = findRoot(input.cwd || process.cwd());
  if (!root) return null;
  if (event === "session-start") {
    // Files changed before this session are somebody else's work. A resumed session keeps its first start.
    const memory = memoryOf(root, input.session_id ?? "");
    if (!memory.known) memory.save({ since: Date.now(), reminded: 0 });
    return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: onSessionStart(root, command) } };
  }
  const reason = onStop(root, command, input.session_id ?? "");
  return reason && { decision: "block", reason };
}
