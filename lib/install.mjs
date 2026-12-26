// One copy lives in ~/.agents/skills (Codex reads it there) and Claude Code gets a link to it.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { remindersOffEverywhere } from "./clients.mjs";
import { LedgerError } from "./ledger.mjs";

const PARTS = ["SKILL.md", "README.md", "LICENSE", "package.json", "bin", "lib", "assets", "references"];
const source = fileURLToPath(new URL("..", import.meta.url));

function places() {
  const home = process.env.PROVENBAR_HOME || homedir();
  const claude = process.env.PROVENBAR_HOME ? join(home, ".claude") : process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  return { shared: join(home, ".agents", "skills", "provenbar"), claude: join(claude, "skills", "provenbar") };
}
const present = (path) => { try { lstatSync(path); return true; } catch { return false; } };
function requireOurs(path) {
  if (!present(path)) return;
  let name;
  try { name = JSON.parse(readFileSync(join(path, "package.json"), "utf8")).name; } catch { /* not ours */ }
  if (name !== "provenbar") throw new LedgerError(`${path} already exists and is not Provenbar. Nothing was changed.`);
}

const remove = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
function move(from, to) {
  // Windows can briefly hold a folder that was just written, for example while it is being scanned.
  for (let attempt = 0; ; attempt++) {
    try { return renameSync(from, to); } catch (error) {
      if (attempt >= 20 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
// The working copy is only deleted once the new one is in place.
function swap(fresh, target) {
  const old = `${target}.old`;
  remove(old);
  if (present(target)) move(target, old);
  try { move(fresh, target); } catch (error) { if (present(old)) move(old, target); throw error; }
  remove(old);
}

export function install() {
  const { shared, claude } = places();
  requireOurs(shared); requireOurs(claude);
  if (!existsSync(shared) || realpathSync(shared) !== realpathSync(source)) {
    const fresh = `${shared}.new`;
    remove(fresh);
    mkdirSync(fresh, { recursive: true });
    for (const part of PARTS) cpSync(join(source, part), join(fresh, part), { recursive: true });
    swap(fresh, shared);
  }
  if (!present(claude)) {
    mkdirSync(dirname(claude), { recursive: true });
    symlinkSync(shared, claude, "junction");
  } else if (realpathSync(claude) !== realpathSync(shared)) throw new LedgerError(`${claude} is a separate copy. Remove it, then run install again.`);
  return `Installed for Codex:       ${shared}\nLinked for Claude Code:    ${claude}\nStart a new session, then say: "Track this project with Provenbar."`;
}

export function uninstall() {
  const { shared, claude } = places();
  requireOurs(shared); requireOurs(claude);
  remindersOffEverywhere();
  if (present(claude)) rmSync(claude, { recursive: !lstatSync(claude).isSymbolicLink(), force: true });
  remove(shared);
  return "Removed the skill and its reminders. Your projects' .provenbar folders were left alone.";
}
