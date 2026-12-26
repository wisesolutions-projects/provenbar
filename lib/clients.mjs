// Turns Provenbar's two reminders on or off for one project. Nothing is added to the user's global settings.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FOLDER, LedgerError, ledgerPath } from "./ledger.mjs";

const EVENTS = { SessionStart: "session-start", Stop: "stop" };
const FILES = { "Claude Code": ".claude/settings.local.json", Codex: ".codex/hooks.json" };
const home = () => process.env.PROVENBAR_HOME || homedir();
const ours = (hook) => typeof hook?.command === "string" && /provenbar\.mjs"? hook /u.test(hook.command);
const git = (root, ...args) => { try { return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim(); } catch { return null; } };

// Remembered so that uninstalling the skill can also clean up the projects that used it.
const listPath = () => join(home(), ".agents", "provenbar-projects.json");
const listed = () => { try { return JSON.parse(readFileSync(listPath(), "utf8")); } catch { return []; } };
function remember(roots) { mkdirSync(dirname(listPath()), { recursive: true }); writeFileSync(listPath(), `${JSON.stringify(roots, null, 1)}\n`); }

function edit(path, commands) {
  const before = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (!before && !commands) return false;
  let settings;
  try { settings = before.trim() ? JSON.parse(before.replace(/^\uFEFF/u, "")) : {}; } catch { throw new LedgerError(`${path} is not valid JSON, so the reminders were not changed there.`); }
  const settled = Object.keys(EVENTS).every((event) => {
    const found = (settings.hooks?.[event] ?? []).flatMap((group) => group.hooks ?? []).filter(ours);
    return commands ? found.length === 1 && found[0].command === commands[event] : !found.length;
  });
  if (settled) return false;
  const hooks = settings.hooks ?? {};
  for (const event of Object.keys(EVENTS)) {
    const groups = (hooks[event] ?? []).map((group) => group.hooks?.some(ours) ? { ...group, hooks: group.hooks.filter((hook) => !ours(hook)) } : group).filter((group) => !group.hooks || group.hooks.length);
    if (commands) groups.push({ hooks: [{ type: "command", command: commands[event], timeout: 20 }] });
    if (groups.length) hooks[event] = groups; else delete hooks[event];
  }
  if (Object.keys(hooks).length) settings.hooks = hooks; else delete settings.hooks;
  if (!Object.keys(settings).length) { rmSync(path); return true; }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.provenbar.tmp`, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(`${path}.provenbar.tmp`, path);
  return true;
}

export function remindersOn(root) {
  const shared = join(home(), ".agents", "skills", "provenbar", "bin", "provenbar.mjs");
  const tool = (existsSync(shared) ? shared : fileURLToPath(new URL("../bin/provenbar.mjs", import.meta.url))).replaceAll("\\", "/");
  const commands = Object.fromEntries(Object.entries(EVENTS).map(([event, name]) => [event, `node "${tool}" hook ${name}`]));
  const notes = [], exclude = git(root, "rev-parse", "--path-format=absolute", "--git-path", "info/exclude"), prefix = git(root, "rev-parse", "--show-prefix") ?? "";
  for (const [client, file] of Object.entries(FILES)) {
    // These files hold a path on this computer, so they must not travel with the repository.
    if (git(root, "ls-files", "--", file)) { notes.push(`${client}: skipped, because ${file} is shared through git`); continue; }
    const changed = edit(join(root, file), commands);
    if (exclude && git(root, "check-ignore", "--", file) === null) { mkdirSync(dirname(exclude), { recursive: true }); appendFileSync(exclude, `\n/${prefix}${file}\n`); }
    notes.push(`${client}: on${changed && client === "Codex" ? ". Codex asks first: open it in this project, type /hooks and trust the two Provenbar entries" : ""}`);
  }
  remember([...new Set([...listed(), root])]);
  return `Reminders in this project only\n  ${notes.join("\n  ")}`;
}

export function remindersOff(root) {
  for (const file of Object.values(FILES)) if (!git(root, "ls-files", "--", file)) edit(join(root, file), null);
  remember(listed().filter((other) => other !== root));
}

export function remindersOffEverywhere() {
  for (const root of listed()) if (existsSync(ledgerPath(root)) || existsSync(join(root, FOLDER))) remindersOff(root);
  rmSync(listPath(), { force: true });
}
