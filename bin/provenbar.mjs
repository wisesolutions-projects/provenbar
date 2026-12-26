#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  FOLDER, LedgerError, SIZES, activeItems, findRoot, fingerprint, insideRoot, describePlan, isStale, ledgerPath, planChecked, recordedStage, newLedger,
  proofFor, provenStage, readLedger, score, stageIndex, update, writeLedger,
} from "../lib/ledger.mjs";
import { remindersOff, remindersOn } from "../lib/clients.mjs";
import { FACTS, describeFacts, refreshFacts } from "../lib/facts.mjs";
import { runHook } from "../lib/hook.mjs";
import { install, uninstall } from "../lib/install.mjs";
import { renderPage } from "../lib/page.mjs";
import { checkScene, loadScene } from "../lib/scene.mjs";
import { HOST, findRunning, startServer } from "../lib/server.mjs";

const HELP = `provenbar: a progress page that only moves when there is proof

Set up
  init --name "Project" [--client "Who"] [--about "One line"] [--timezone Europe/London]
                                    also turns on the reminders here, unless
                                    --no-hooks is given
  hooks on|off                      reminders for Claude Code and Codex, in this
                                    project only
  area ID "Title" [--summary "Where it stands"] [--next "What happens next"]
  add AREA "Item" [--id ID] [--size s|m|l] [--files src/a,src/b]
  edit ITEM [--title ..] [--size ..] [--files ..] [--area ..]

Move work forward
  start ITEM                        being built
  built ITEM                        built, not checked yet
  prove ITEM -- COMMAND             runs the check; counts only if it passes
  prove ITEM --note "What you saw"  a check no command can make
      add --stage live when it was checked in real use
  accept ITEM --by "Name"           a person confirmed it

Prove the plan is complete
  scope --files brief.md,docs/spec.md  you compared every line of the brief with
  scope --note "What you compared"     the plan; expires when either changes
  finish --by "Name"                a person closed the project. Until then the
                                    total stops at 99%, whatever is accepted

Show the project's facts
  stack "Next.js: website" "Supabase: database and sign-in" ...
  facts [--started 2026-08-14] [--hide tokens,size]
                                    measures days, size and tokens used;
                                    --hide leaves some out of client copies;
                                    --show cost adds the dollar estimate to them

Keep it honest
  reopen ITEM --reason "Why" [--to STAGE]
  drop ITEM --reason "Why"          out of scope; stays on record
  wait ITEM --on "Who" --reason "What is needed"
  resume ITEM
  note "Plain update" [--share]     --share also shows it in client copies

See it
  serve [--background] [--port N]   open the page on localhost
  stop
  status
  export FILE.html [--full]         one file to send; client-safe unless --full
  scene                             check .provenbar/scene.svg
  doctor                            find missing or out-of-date proof

Install
  install                           add the skill to Claude Code and Codex
  uninstall

Every project command accepts --root PATH.`;

const stop = (message) => { throw new LedgerError(message); };
const raw = process.argv.slice(2), split = raw.indexOf("--");
const command = split < 0 ? null : raw.slice(split + 1);
const string = { type: "string" }, flag = { type: "boolean" };

async function main() {
  const { values: o, positionals } = parseArgs({
    args: split < 0 ? raw : raw.slice(0, split), allowPositionals: true,
    options: { root: string, name: string, client: string, about: string, timezone: string, summary: string, next: string, id: string, size: string, files: string, title: string, area: string, stage: string, note: string, by: string, reason: string, to: string, on: string, port: string, started: string, hide: string, show: string, share: flag, background: flag, full: flag, "no-hooks": flag, help: { ...flag, short: "h" } },
  });
  const [action, first, second, ...extra] = positionals;
  if (!action || o.help || action === "help") return console.log(HELP);
  if (extra.length && action !== "stack") stop(`Unexpected "${extra[0]}". Put titles in quotes.`);

  if (action === "install") return console.log(install());
  // A reminder must never break the session it runs in, so any problem here stays silent.
  if (action === "hook") {
    try {
      const reply = runHook(first, JSON.parse(readFileSync(0, "utf8")), `node "${fileURLToPath(import.meta.url).replaceAll("\\", "/")}"`);
      if (reply) console.log(JSON.stringify(reply));
    } catch { /* silent */ }
    return;
  }
  if (action === "uninstall") return console.log(uninstall());

  if (action === "init") {
    const root = resolve(o.root ?? process.cwd());
    if (existsSync(ledgerPath(root))) stop(`This project already has a ledger: ${ledgerPath(root)}`);
    writeLedger(root, newLedger({ name: o.name ?? basename(root), client: o.client, about: o.about, timezone: o.timezone }));
    writeFileSync(join(root, FOLDER, ".gitignore"), ".lock/\n*.tmp\nserver.log\n");
    console.log(`Created ${ledgerPath(root)}`);
    if (!o["no-hooks"]) console.log(remindersOn(realpathSync.native(root)));
    return;
  }

  const found = o.root ? resolve(o.root) : findRoot();
  if (!found || !existsSync(ledgerPath(found))) stop(`No ${FOLDER}/progress.json here or above. Run "provenbar init" in the project folder.`);
  const root = realpathSync.native(found);
  const need = (value, what) => value?.trim() ? value.trim() : stop(`${action} needs ${what}.`);
  const files = () => o.files === undefined ? undefined : o.files.split(",").map((path) => path.trim()).filter(Boolean).map((path) => insideRoot(root, path));
  const size = () => o.size === undefined ? undefined : Object.hasOwn(SIZES, o.size) ? o.size : stop("Size must be s, m or l.");
  const item = (ledger, id = first) => ledger.items.find((entry) => entry.id === need(id, "an item id")) ?? stop(`There is no item "${id}".`);
  const open = (ledger) => { const entry = item(ledger); return entry.dropped ? stop(`"${entry.id}" was dropped from the plan.`) : entry; };
  const stage = (ledger, id) => ledger.stages[stageIndex(ledger, id)] ?? stop(`There is no stage "${id}". Use: ${ledger.stages.map((entry) => entry.id).join(", ")}.`);
  // share: true shows the same text in client copies, a string shows that text instead, false keeps it internal.
  const log = (ledger, at, text, share = true) => ledger.log.push({ at, text, ...(share ? { share } : {}) });
  const report = () => { const ledger = readLedger(root); console.log(`${ledger.project.name}: ${Math.floor(score(ledger))}%`); };
  // The first time work moves, the plan as it stands becomes the original scope.
  const begin = (ledger, at) => { ledger.baseline ??= { at, ids: activeItems(ledger).map((entry) => entry.id) }; };

  function advance(id) {
    update(root, (ledger, at) => {
      const entry = open(ledger), target = stage(ledger, id);
      if (stageIndex(ledger, id) <= stageIndex(ledger, entry.stage)) stop(`"${entry.id}" is already at "${entry.stage}". Use reopen to move it back.`);
      begin(ledger, at);
      entry.stage = id;
      log(ledger, at, `${entry.title}: ${target.name.toLowerCase()}`);
    });
    report();
  }

  switch (action) {
    case "area": update(root, (ledger, at) => {
      const id = need(first, "an id");
      const known = ledger.areas.find((entry) => entry.id === id);
      const change = Object.fromEntries(Object.entries({ title: second, summary: o.summary, next: o.next }).filter(([, value]) => value !== undefined));
      if (known) Object.assign(known, change); else ledger.areas.push({ id, title: need(second, "a title"), summary: "", next: "", ...change });
      if (known) log(ledger, at, `${known.title}: summary updated`, false);
    }); return report();

    case "add": {
      const id = update(root, (ledger, at) => {
        const area = ledger.areas.find((entry) => entry.id === need(first, "an area id")) ?? stop(`There is no area "${first}". Create it with: provenbar area ${first} "Title"`);
        let number = 1;
        while (ledger.items.some((entry) => entry.id === `${area.id}-${number}`)) number++;
        const entry = { id: o.id ?? `${area.id}-${number}`, area: area.id, title: need(second, "a title"), size: size() ?? "m", stage: ledger.stages[0].id, files: files() ?? [], addedAt: at, proof: [] };
        ledger.items.push(entry);
        if (ledger.baseline) log(ledger, at, `Added to the plan: ${entry.title}`);
        return entry.id;
      });
      return console.log(`Added ${id}`);
    }

    case "edit": update(root, (ledger, at) => {
      const entry = open(ledger), before = entry.title;
      if (o.area !== undefined && !ledger.areas.some((area) => area.id === o.area)) stop(`There is no area "${o.area}".`);
      const change = Object.fromEntries(Object.entries({ title: o.title, size: size(), files: files(), area: o.area }).filter(([, value]) => value !== undefined));
      if (!Object.keys(change).length) stop("Nothing to change. Use --title, --size, --files or --area.");
      Object.assign(entry, change);
      // Old proof described the old item, so a changed file list needs a fresh check.
      if (change.files) for (const proof of entry.proof) if (proof.kind !== "person") delete proof.files;
      log(ledger, at, `Edited ${before}: ${Object.keys(change).join(", ")}`, false);
    }); return report();

    case "start": return advance("building");
    case "built": return advance("built");

    case "prove": {
      const ledger = readLedger(root), entry = open(ledger), target = stage(ledger, o.stage ?? "tested");
      if (target.proof !== "evidence") stop(target.proof === "person" ? `"${target.name}" needs a person: provenbar accept ${entry.id} --by "Name"` : `"${target.name}" needs no proof.`);
      if (Boolean(command?.length) === Boolean(o.note?.trim())) stop("prove needs either a command after -- or a --note, not both.");
      const empty = command && emptyCheck(command.join(" "));
      if (empty) stop(`"${command.join(" ").slice(0, 80)}" ${empty}. Use a check that exercises the item, or --note with what you saw.`);
      const covered = fingerprint(root, entry.files);
      const proof = { stage: target.id, kind: command ? "command" : "note", detail: command ? hideSecrets(command.join(" ")) : o.note.trim(), ...(covered ? { files: covered } : {}) };
      const passed = !command || run(command, root);
      const moved = passed && command && covered !== fingerprint(root, entry.files);
      update(root, (now, at) => {
        const current = open(now);
        begin(now, at);
        if (!passed) {
          const lost = proofFor(current, target);
          for (const old of current.proof) if (stageIndex(now, old.stage) >= stageIndex(now, target.id)) old.void = `check failed ${at}`;
          if (lost) log(now, at, `${current.title}: a check that used to pass now fails`, `${current.title}: back in progress`);
          return;
        }
        if (moved) return;
        current.proof.push({ ...proof, at });
        if (stageIndex(now, target.id) > stageIndex(now, current.stage)) current.stage = target.id;
        log(now, at, `${current.title}: ${target.name.toLowerCase()}`);
      });
      if (moved) stop("The check passed, but the item's files changed while it ran. Nothing was recorded. Run it again.");
      report();
      if (!passed) stop(`The check failed, so ${entry.id} did not earn "${target.name}".`);
      if (!entry.files.length) console.log(`Tip: add --files to ${entry.id} (provenbar edit) so its proof expires when the code changes.`);
      return;
    }

    case "accept": update(root, (ledger, at) => {
      const entry = open(ledger), by = need(o.by, 'the person\'s name: --by "Name"'), final = ledger.stages.at(-1);
      begin(ledger, at);
      const covered = fingerprint(root, entry.files);
      entry.proof.push({ stage: final.id, kind: "person", by, detail: o.note?.trim() ?? "", at, ...(covered ? { files: covered } : {}) });
      entry.stage = final.id;
      delete entry.blocked;
      log(ledger, at, `${entry.title}: accepted by ${by}`);
    }); return report();

    case "hooks":
      if (first !== "on" && first !== "off") stop("Use: hooks on, or hooks off.");
      if (first === "on") console.log(remindersOn(root)); else { remindersOff(root); console.log("Reminders are off in this project."); }
      return;

    case "scope": {
      const against = files() ?? [];
      if (!against.length && !o.note?.trim()) stop("scope needs --files with the brief, or --note saying what you compared the plan with.");
      const missing = against.find((path) => !existsSync(join(root, path)));
      if (missing) stop(`There is no ${missing}.`);
      update(root, (ledger, at) => {
        if (!activeItems(ledger).length) stop("The plan has no items yet.");
        ledger.scope = { at, ...describePlan(ledger, against), note: o.note?.trim() ?? "" };
        log(ledger, at, "The plan was compared with the brief", false);
      });
      return report();
    }

    case "finish": update(root, (ledger, at) => {
      const by = need(o.by, 'the person\'s name: --by "Name"'), items = activeItems(ledger), open = items.filter((entry) => provenStage(ledger, entry) < ledger.stages.length - 1);
      if (!items.length) stop("The plan has no items yet.");
      if (open.length) stop(`${open.length} item${open.length === 1 ? " is" : "s are"} not accepted with current proof: ${open.slice(0, 8).map((entry) => entry.id).join(", ")}`);
      if (!planChecked(ledger)) stop("Compare the plan with the brief first: provenbar scope");
      ledger.finished = { at, by, plan: ledger.scope.plan };
      log(ledger, at, `Project finished, confirmed by ${by}`, "Project finished");
    }); return report();

    case "reopen": update(root, (ledger, at) => {
      const entry = open(ledger), reason = need(o.reason, "--reason"), target = stage(ledger, o.to ?? "building");
      if (stageIndex(ledger, target.id) >= stageIndex(ledger, entry.stage)) stop(`"${entry.id}" is at "${entry.stage}"; reopen can only move it back.`);
      for (const proof of entry.proof) if (stageIndex(ledger, proof.stage) > stageIndex(ledger, target.id)) proof.void = `reopened ${at}`;
      entry.stage = target.id;
      log(ledger, at, `${entry.title}: reopened. ${reason}`, `${entry.title}: back in progress`);
    }); return report();

    case "drop": update(root, (ledger, at) => {
      const entry = open(ledger);
      entry.dropped = { at, reason: need(o.reason, "--reason") };
      log(ledger, at, `Removed from the plan: ${entry.title}. ${entry.dropped.reason}`, `Removed from the plan: ${entry.title}`);
    }); return report();

    case "wait": update(root, (ledger, at) => {
      const entry = open(ledger);
      entry.blocked = { on: need(o.on, "--on"), reason: need(o.reason, "--reason"), at };
      log(ledger, at, `${entry.title}: waiting on ${entry.blocked.on}. ${entry.blocked.reason}`);
    }); return report();

    case "resume": update(root, (ledger, at) => {
      const entry = open(ledger);
      if (!entry.blocked) stop(`"${entry.id}" is not waiting on anything.`);
      delete entry.blocked;
      log(ledger, at, `${entry.title}: moving again`);
    }); return report();

    case "stack": update(root, (ledger, at) => {
      ledger.project.stack = [first, second, ...extra].filter(Boolean).map((entry) => {
        const [name, ...use] = entry.split(":");
        return { name: need(name, "a name for every entry"), use: use.join(":").trim() };
      });
      if (!ledger.project.stack.length) stop('stack needs entries such as "Next.js: website".');
      log(ledger, at, "Stack updated", false);
    }); return report();

    case "facts": {
      const hide = o.hide?.split(",").map((name) => name.trim()).filter(Boolean);
      const unknown = hide?.find((name) => !FACTS.includes(name));
      if (unknown) stop(`Cannot hide "${unknown}". Use: ${FACTS.join(", ")}.`);
      if (o.show !== undefined && !["cost", "none"].includes(o.show)) stop("--show takes cost, or none to take it back.");
      if (o.started !== undefined || hide || o.show) update(root, (ledger, at) => {
        if (o.started !== undefined) ledger.project.started = o.started;
        if (hide) ledger.project.hide = hide;
        if (o.show) ledger.project.show = o.show === "cost" ? ["cost"] : [];
        log(ledger, at, "Project facts updated", false);
      });
      const ledger = readLedger(root);
      await refreshFacts(root, ledger);
      const { days, size, tokens } = describeFacts(root, ledger, { full: true, now: new Date() });
      if (days) console.log(`Day ${days.count}, started ${days.started}`);
      if (size) console.log(`${(size.bytes / 1e6).toFixed(1)} MB on disk, of which ${(size.parts.own / 1e6).toFixed(1)} MB in ${size.files} files made for the project`);
      console.log(tokens ? `${tokens.processed.toLocaleString("en-GB")} tokens processed, ${tokens.written.toLocaleString("en-GB")} written, counted since ${tokens.since}` : "No Claude Code or Codex sessions found for this folder");
      for (const model of tokens?.models ?? []) console.log(`  ${model.name}: ${model.tokens.toLocaleString("en-GB")}${model.cost === null ? ", price unknown" : `, about $${model.cost.toFixed(2)} at public prices`}`);
      return;
    }

    case "note": update(root, (ledger, at) => log(ledger, at, need(first, "some text"), Boolean(o.share))); return console.log("Noted.");

    case "status": {
      const ledger = readLedger(root), items = activeItems(ledger);
      report();
      for (const [index, entry] of ledger.stages.entries()) console.log(`  ${String(items.filter((one) => provenStage(ledger, one) === index).length).padStart(4)}  ${entry.name}`);
      for (const one of items.filter((entry) => entry.blocked)) console.log(`  Waiting on ${one.blocked.on}: ${one.title} (${one.id})`);
      return;
    }

    case "serve": {
      const running = await findRunning(root);
      if (running) return console.log(`Already open at http://${HOST}:${running}/`);
      const port = o.port === undefined ? undefined : Number(o.port);
      if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) stop("--port needs a number from 1 to 65535.");
      if (o.background) {
        readLedger(root);
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "serve", "--root", root, ...(port ? ["--port", String(port)] : [])], { detached: true, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
        const url = await new Promise((ready, failed) => {
          let text = "";
          child.stdout.on("data", (chunk) => { text += chunk; const match = /http:\S+/u.exec(text); if (match) ready(match[0]); });
          child.once("error", failed);
          child.once("exit", () => failed(new LedgerError("The page could not start. Run serve without --background to see why.")));
          setTimeout(() => failed(new LedgerError("The page did not start within 15 seconds.")), 15000).unref();
        });
        child.stdout.destroy(); child.unref();
        return console.log(`Open at ${url}`);
      }
      const server = await startServer(root, { port });
      console.log(`Open at ${server.url}`);
      // Reading long session logs takes a few seconds, so it runs beside the page instead of holding it up.
      const measure = () => spawn(process.execPath, [fileURLToPath(import.meta.url), "facts", "--root", root], { stdio: "ignore", windowsHide: true }).on("error", () => {});
      measure();
      setInterval(measure, 30 * 60000).unref();
      for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
      return;
    }

    case "stop": {
      const running = await findRunning(root);
      if (!running) return console.log("The page is not running.");
      await fetch(`http://${HOST}:${running}/stop`, { method: "POST", headers: { "x-provenbar": "stop" } });
      return console.log("Stopped.");
    }

    case "export": {
      const target = resolve(need(first, "a file name"));
      await refreshFacts(root, readLedger(root));
      const { html } = renderPage(root, readLedger(root), { full: Boolean(o.full) });
      mkdirSync(resolve(target, ".."), { recursive: true });
      writeFileSync(target, html);
      return console.log(`Saved ${target}${o.full ? " (includes internal details)" : " (client-safe: no ids, file names or check details)"}`);
    }

    case "scene": {
      const scene = loadScene(root);
      if (scene.problems.length) stop(`scene.svg cannot be used:\n  ${scene.problems.join("\n  ")}`);
      if (!scene.own) return console.log(`No ${FOLDER}/scene.svg yet, so the page shows the default bridge.`);
      const { advice, steps } = checkScene(scene.svg);
      return console.log([`scene.svg is safe to use. ${steps.length} parts appear as progress grows.`, ...advice].join("\n  "));
    }

    case "doctor": return doctor(root);
    default: stop(`Unknown command "${action}". Run "provenbar help".`);
  }
}

function run(words, cwd) {
  const quote = (word) => /^[\w@%+=:,./\\-]+$/u.test(word) ? word : process.platform === "win32" ? `"${word.replaceAll('"', '""')}"` : `'${word.replaceAll("'", `'\\''`)}'`;
  const { status, error, stdout, stderr } = spawnSync(words.length === 1 ? words[0] : words.map(quote).join(" "), { cwd, shell: true, encoding: "utf8", maxBuffer: 1e9, stdio: ["inherit", "pipe", "pipe"] });
  process.stdout.write(stdout ?? ""); process.stderr.write(stderr ?? "");
  if (error) stop(`The check could not start: ${error.message}`);
  if (status === 0 && ranNothing(`${stdout}\n${stderr}`)) stop("The command passed without running a single test, so nothing was recorded. Check the test name or filter.");
  return status === 0;
}

// Commands that succeed whatever state the item is in.
function emptyCheck(text) {
  const words = text.trim().replace(/^(?:(?:npx|pnpm|yarn|bunx?)\s+(?:-\S+\s+|exec\s+|dlx\s+)*|npm\s+(?:run|exec)\s+(?:-\S+\s+)*|pnpm\s+run\s+)/u, "");
  if (/[;&|]/u.test(words)) return null;
  if (/^(?:echo|printf|true|exit|:|cd|ls|dir|pwd|cat|type|sleep|git\s+(?:status|log|diff))(?:\s|$)/iu.test(words)) return "passes whether or not the item works";
  if (/^(?:tsc|eslint|prettier|biome|stylelint|lint|typecheck|type-check|format|build)(?:[\s:]|$)/iu.test(words) || /^(?:next|vite)\s+build\b/u.test(words)) return "shows that the code is well formed, not that the item works";
  return null;
}
// Several test runners report success when a filter matches nothing.
const ranNothing = (output) => {
  const text = output.replace(/\u001b\[[\d;]*m/gu, "");
  // With nothing to run, Node reports the test file itself as one passing test.
  const passed = /^(?:#|\u2139) tests \d/mu.test(text) ? [...text.matchAll(/^\s*(?:ok \d+ - |\u2714 )(.+?)(?: \([\d.]+ms\))?\s*$/gmu)].map((match) => match[1]) : [];
  return (passed.length > 0 && passed.every((name) => /\.[cm]?[jt]sx?$/u.test(name))) || (/^(?:#|\u2139) pass 0$/mu.test(text) && !/^(?:#|\u2139) pass [1-9]/mu.test(text)) || (/^running 0 tests$/mu.test(text) && !/^running [1-9]\d* tests?$/mu.test(text)) || (/\[no tests to run\]/u.test(text) && !/^ok\s(?!.*\[no tests to run\])/mu.test(text));
};

function hideSecrets(text) {
  return text.replace(/\b(\w*(?:key|token|secret|password|passwd|auth)\w*)(\s*[=:]\s*|\s+)(\S+)/giu, "$1$2[hidden]").replace(/(\/\/[^/\s:@]+:)[^@\s]+@/gu, "$1[hidden]@").slice(0, 300);
}

function doctor(root) {
  const ledger = readLedger(root), items = activeItems(ledger), findings = [];
  const say = (list, text) => { if (list.length) findings.push(`${list.length} ${text}: ${list.slice(0, 8).map((entry) => entry.id).join(", ")}${list.length > 8 ? ", ..." : ""}`); };
  say(items.filter((entry) => recordedStage(ledger, entry) < stageIndex(ledger, entry.stage)), "claim a stage without its proof, so they count for less");
  say(items.filter((entry) => isStale(ledger, entry)), "changed since they were last checked, so they lost that credit until proven again");
  say(items.filter((entry) => ledger.stages[provenStage(ledger, entry)].proof !== "none" && !entry.files.length), "have no files listed, so out-of-date proof cannot be noticed");
  if (items.length && !planChecked(ledger)) findings.push("The plan has not been compared with the brief since it last changed. Anything it forgot is missing from the percentage.");
  // Sizes are estimates. If the result depends on them, say so.
  const even = score({ ...ledger, items: items.map((entry) => ({ ...entry, size: "s" })) }, items.map((entry) => ({ ...entry, size: "s" }))), sized = score(ledger, items);
  if (Math.abs(even - sized) >= 5) findings.push(`The percentage leans on the size estimates: ${Math.floor(sized)}% as sized, ${Math.floor(even)}% if every item were equal. Look at the sizes again.`);
  const weight = items.reduce((sum, entry) => sum + SIZES[entry.size], 0);
  if (items.length >= 5) say(items.filter((entry) => SIZES[entry.size] / weight > 0.15), "hold more than 15% of the project each, so split them");
  const proofs = items.map((entry) => ({ id: entry.id, proof: entry.proof.findLast((one) => !one.void && one.kind !== "person") })).filter((entry) => entry.proof), commands = new Map();
  for (const entry of proofs) if (entry.proof.kind === "command") commands.set(entry.proof.detail, [...(commands.get(entry.proof.detail) ?? []), entry]);
  for (const [detail, same] of commands) if (same.length > 3) say(same, `share one check (${detail.slice(0, 60)}), which rarely exercises each of them`);
  const told = proofs.filter((entry) => entry.proof.kind === "note");
  if (told.length > proofs.length / 2) findings.push(`${told.length} of ${proofs.length} checked items rest on a written note, not on a command that can be run again.`);
  if (!loadScene(root).own) findings.push("There is no usable scene.svg, so the page shows the default bridge.");
  const light = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [a, b, least] of [["ink", "sky", 7], ["ink", "paper", 7], ["accent", "paper", 4.5]]) {
    const ratio = contrast(ledger.theme[a], ledger.theme[b]);
    if (ratio < least) findings.push(`theme.${a} on theme.${b} is hard to read (${ratio.toFixed(1)}:1, needs ${least}:1).`);
  }
  console.log(findings.length ? findings.join("\n") : "Everything counted has current proof.");
}

main().catch((error) => {
  console.error(error instanceof LedgerError || error.code?.startsWith?.("ERR_PARSE_ARGS") ? error.message : error);
  process.exitCode = 1;
});
