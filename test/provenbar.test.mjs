import { Script } from "node:vm";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { readLedger, score } from "../lib/ledger.mjs";
import { checkScene } from "../lib/scene.mjs";
import { startServer } from "../lib/server.mjs";

const bin = fileURLToPath(new URL("../bin/provenbar.mjs", import.meta.url));
const made = [];
after(() => { for (const path of made) rmSync(path, { recursive: true, force: true }); });
const temporary = () => { const path = realpathSync.native(mkdtempSync(join(tmpdir(), "provenbar-"))); made.push(path); return path; };
const nobody = temporary();
const run = (root, ...args) => { const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PROVENBAR_HOME: nobody } }); return { status, out: stdout + stderr }; };
function project(...items) {
  const root = temporary(), ok = (...args) => { const result = run(root, ...args); assert.equal(result.status, 0, result.out); return result.out; };
  ok("init", "--name", "Test", "--timezone", "Europe/London");
  ok("area", "a", "Area");
  for (const [title, ...rest] of items) ok("add", "a", title, ...rest);
  return { root, ok, no: (...args) => { const result = run(root, ...args); assert.notEqual(result.status, 0, result.out); return result.out; }, now: () => score(readLedger(root)), item: (id) => readLedger(root).items.find((entry) => entry.id === id) };
}

test("a passing command earns the stage; a failing one does not", () => {
  const p = project(["One"]);
  p.ok("built", "a-1"); assert.equal(p.now(), 40);
  p.no("prove", "a-1", "--", process.execPath, "-e", "process.exit(3)"); assert.equal(p.now(), 40);
  p.ok("prove", "a-1", "--", process.execPath, "-e", "process.exit(0)"); assert.equal(p.now(), 60);
});

test("a check that stops passing takes its credit back", () => {
  const p = project(["One"]);
  p.ok("prove", "a-1", "--", process.execPath, "-e", "0");
  p.ok("accept", "a-1", "--by", "Ana"); assert.equal(p.now(), 99);
  p.no("prove", "a-1", "--", process.execPath, "-e", "process.exit(1)"); assert.equal(p.now(), 40);
});

test("a stage written in by hand without proof counts for less", () => {
  const p = project(["One"]), path = join(p.root, ".provenbar/progress.json"), ledger = JSON.parse(readFileSync(path));
  ledger.items[0].stage = "accepted"; writeFileSync(path, JSON.stringify(ledger));
  assert.equal(p.now(), 40);
  assert.match(p.ok("doctor"), /without its proof/u);
});

test("only a named person can accept", () => {
  const p = project(["One"]);
  p.no("accept", "a-1"); p.no("prove", "a-1", "--stage", "accepted", "--note", "done");
  assert.equal(p.now(), 0);
});

test("size weighs the score and it is never rounded up to 100", () => {
  const p = project(["Big", "--size", "l"], ["Small", "--size", "s"]);
  p.ok("accept", "a-1", "--by", "Ana"); assert.equal(p.now(), 80);
  const ledger = readLedger(p.root);
  const many = Array.from({ length: 3000 }, (_, index) => ({ ...ledger.items[0], id: `x${index}` }));
  assert.equal(score(ledger, [...many, ledger.items[1]]), 99.9);
});

test("proof goes stale when covered files change, but not from line endings", () => {
  const p = project(["One"]);
  mkdirSync(join(p.root, "src")); writeFileSync(join(p.root, "src/a.js"), "one\ntwo\n");
  p.ok("edit", "a-1", "--files", "src");
  p.ok("prove", "a-1", "--", process.execPath, "-e", "0");
  assert.doesNotMatch(p.ok("doctor"), /changed since/u);
  writeFileSync(join(p.root, "src/a.js"), "one\r\ntwo\r\n"); assert.doesNotMatch(p.ok("doctor"), /changed since/u);
  writeFileSync(join(p.root, "src/b.js"), "new"); assert.match(p.ok("doctor"), /changed since/u);
  p.no("edit", "a-1", "--files", "../outside");
});

test("reopen removes later proof; drop keeps a record; added work lowers the score", () => {
  const p = project(["One"], ["Two"]);
  p.ok("accept", "a-1", "--by", "Ana"); assert.equal(p.now(), 50);
  p.ok("add", "a", "Found later", "--size", "l"); assert.equal(p.now(), 25);
  assert.equal(readLedger(p.root).baseline.ids.length, 2);
  p.ok("drop", "a-3", "--reason", "Not needed"); assert.equal(p.now(), 50);
  assert.equal(p.item("a-3").dropped.reason, "Not needed");
  p.ok("reopen", "a-1", "--reason", "Wrong total"); assert.equal(p.now(), 7.5);
  p.no("prove", "a-3", "--note", "x");
});

test("many agents can write at once without losing anything", async () => {
  const p = project();
  await Promise.all(Array.from({ length: 12 }, (_, index) => promisify(execFile)(process.execPath, [bin, "add", "a", `Item ${index}`], { cwd: p.root })));
  assert.equal(readLedger(p.root).items.length, 12);
});

test("client copies leave out internal details; secrets never reach the ledger", () => {
  const p = project(["Visible title"]);
  p.ok("prove", "a-1", "--", process.execPath, "-e", "0", "--", "--token=hunter2value", "INTERNALPATH");
  p.ok("note", "INTERNALNOTE"); p.ok("note", "Shared update", "--share");
  p.ok("reopen", "a-1", "--reason", "INTERNALREASON");
  assert.doesNotMatch(readFileSync(join(p.root, ".provenbar/progress.json"), "utf8"), /hunter2value/u);
  p.ok("export", "client.html"); p.ok("export", "full.html", "--full");
  const client = readFileSync(join(p.root, "client.html"), "utf8");
  assert.match(client, /Visible title/u); assert.match(client, /Shared update/u);
  assert.doesNotMatch(client, /INTERNAL|"a-1"/u);
  const { view } = JSON.parse(/id="data">(.*?)<\/script>/u.exec(client)[1]);
  assert.ok(view.recent.length && view.recent.every((entry) => !("at" in entry)) && view.updatedAt === null, "client copies do not say how long ago work moved");
  assert.match(readFileSync(join(p.root, "full.html"), "utf8"), /INTERNALREASON/u);
});

test("facts are measured, never counted twice, kept after logs are deleted, and can be hidden from clients", () => {
  const p = project(["One"]), home = temporary(), root = p.root;
  const facts = (...args) => { const { status, stdout, stderr } = spawnSync(process.execPath, [bin, "facts", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PROVENBAR_HOME: home } }); assert.equal(status, 0, stderr); return stdout; };
  writeFileSync(join(root, "a.txt"), "12345"); mkdirSync(join(root, "node_modules")); writeFileSync(join(root, "node_modules/big.js"), "x".repeat(9999));
  const claude = join(home, ".claude/projects", root.replace(/[^a-z0-9]/giu, "-")), codex = join(home, ".codex/sessions/2026/12/01");
  mkdirSync(claude, { recursive: true }); mkdirSync(codex, { recursive: true });
  const message = (id, output) => JSON.stringify({ type: "assistant", timestamp: "2026-12-01T10:00:00Z", message: { id, usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: output } } });
  // The same message is logged several times while it streams, and again when a session is resumed.
  writeFileSync(join(claude, "one.jsonl"), [message("m1", 1), message("m1", 5)].join("\n"));
  writeFileSync(join(claude, "two.jsonl"), [message("m1", 5), message("m2", 5)].join("\n"));
  const count = (total, last) => JSON.stringify({ timestamp: "t", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total, input_tokens: total * 0.9, output_tokens: total / 10 }, last_token_usage: { total_tokens: last, input_tokens: last * 0.9, output_tokens: last / 10 } } } });
  const session = (id, cwd, ...counts) => writeFileSync(join(codex, `${id}.jsonl`), [JSON.stringify({ type: "session_meta", payload: { id, cwd, timestamp: "2026-12-02T10:00:00Z" } }), ...counts].join("\n"));
  session("fresh", root, count(100, 100), count(300, 200));
  session("forked", root, count(1050, 50), count(1100, 50));
  session("elsewhere", `${root}-other`, count(9000, 9000));
  const expected = /^630 tokens processed, 50 written, counted since 2026-12-01$/mu;
  assert.match(facts("--started", "2026-11-30"), expected);
  assert.match(facts(), /in 1 files made/u);
  const { size } = JSON.parse(readFileSync(join(root, ".provenbar/facts.json"), "utf8"));
  assert.equal(size.parts.own, 5); assert.equal(size.parts.libraries, 9999); assert.equal(size.bytes, Object.values(size.parts).reduce((sum, part) => sum + part, 0));
  const priced = () => { const text = facts(); return Object.fromEntries([...text.matchAll(/^ {2}(.+): ([\d,]+), about \$([\d.]+)/gmu)].map((match) => [match[1], [match[2], Number(match[3])]])); };
  // Two models in one session, the second one past the size where the long price starts.
  const spend = (input, cached, output, last) => JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, total_tokens: input + output }, last_token_usage: last } } });
  const turn = (model) => JSON.stringify({ type: "turn_context", payload: { model } });
  const other = temporary(); session("mixed", other, turn("gpt-6.2-sol"), spend(200000, 100000, 1000, { input_tokens: 200000, cached_input_tokens: 100000, output_tokens: 1000 }), turn("gpt-6.3-astra"), spend(600000, 400000, 2000, {}));
  p.ok("init", "--name", "Other", "--root", other, "--no-hooks");
  const table = facts("--root", other);
  assert.match(table, /GPT-6\.2 Sol: 201,000, about \$0\.22 /u); assert.match(table, /GPT-6\.3 Astra: 401,000, about \$1\.90 /u);
  assert.deepEqual(priced(), {});
  rmSync(join(home, ".codex"), { recursive: true }); assert.match(facts(), expected);
  p.ok("stack", "Next.js: website", "Supabase: database", "Stripe: payments", "Resend: email");
  const read = (...args) => { p.ok("export", "x.html", ...args); return JSON.parse(/id="data">(.*?)<\/script>/u.exec(readFileSync(join(root, "x.html"), "utf8"))[1]).view.facts; };
  assert.equal(read().tokens.processed, 630); assert.equal(read().tokens.prices, undefined); assert.ok(read().tokens.models.every((model) => !("cost" in model)));
  p.ok("facts", "--show", "cost"); assert.ok(read().tokens.prices); p.ok("facts", "--show", "none"); assert.equal(read().stack.length, 4); assert.equal(read().days.started, "2026-11-30");
  p.ok("facts", "--hide", "tokens"); assert.equal(read().tokens, undefined); assert.equal(read("--full").tokens.processed, 630);
  p.no("facts", "--hide", "money"); p.no("facts", "--started", "yesterday");
});

test("100% needs every item accepted, a plan checked against the brief, and a person closing it", () => {
  const p = project(["One"]), brief = join(p.root, "brief.md"); writeFileSync(brief, "One thing");
  p.no("finish", "--by", "Ana"); p.no("scope"); p.no("scope", "--files", "missing.md");
  p.ok("accept", "a-1", "--by", "Ana"); assert.equal(p.now(), 99);
  p.no("finish", "--by", "Ana");
  p.ok("scope", "--files", "brief.md"); assert.equal(p.now(), 99); p.no("finish");
  p.ok("finish", "--by", "Ana"); assert.equal(p.now(), 100);
  writeFileSync(brief, "Two things"); assert.equal(p.now(), 99); assert.match(p.ok("doctor"), /compared with the brief/u);
  p.ok("scope", "--files", "brief.md"); assert.equal(p.now(), 100);
  p.ok("add", "a", "Two"); assert.equal(p.now(), 50);
  p.ok("drop", "a-2", "--reason", "No"); assert.equal(p.now(), 100);
});

test("changed code loses its credit until it is checked again, even when a person had accepted it", () => {
  const p = project(["One", "--files", "a.js"]); writeFileSync(join(p.root, "a.js"), "1");
  const check = ["prove", "a-1", "--", process.execPath, "-e", "0"];
  p.ok(...check); assert.equal(p.now(), 60); p.ok("accept", "a-1", "--by", "Ana"); assert.equal(p.now(), 99);
  writeFileSync(join(p.root, "a.js"), "2"); assert.equal(p.now(), 40);
  p.ok(...check); assert.equal(p.now(), 99);
});

test("a check that checks nothing is refused", () => {
  const p = project(["One"]); writeFileSync(join(p.root, "t.test.mjs"), 'import test from "node:test"; test("real", () => {});');
  for (const command of [["echo", "ok"], ["true"], ["npx", "tsc", "--noEmit"], ["npm", "run", "lint"], ["npm", "run", "build"]]) p.no("prove", "a-1", "--", ...command);
  const env = { ...process.env, PROVENBAR_HOME: nobody }; delete env.NODE_TEST_CONTEXT;
  const prove = (pattern) => spawnSync(process.execPath, [bin, "prove", "a-1", "--", process.execPath, "--test", `--test-name-pattern=${pattern}`, "t.test.mjs"], { cwd: p.root, encoding: "utf8", env });
  const none = prove("absent"); assert.notEqual(none.status, 0, none.stdout); assert.equal(p.now(), 0);
  const real = prove("real"); assert.equal(real.status, 0, real.stdout + real.stderr); assert.equal(p.now(), 60);
});

test("reminders speak once per batch of work and only in tracked projects", () => {
  const p = project(["One"]);
  const hook = (event, input, extra = {}) => { const { status, stdout } = spawnSync(process.execPath, [bin, "hook", event], { cwd: nobody, encoding: "utf8", input: JSON.stringify({ session_id: `s${process.pid}${p.root}`, cwd: p.root, ...input }), env: { ...process.env, ...extra } }); assert.equal(status, 0); return stdout.trim() ? JSON.parse(stdout) : null; };
  assert.equal(hook("stop", { cwd: nobody }), null); assert.equal(hook("session-start", { cwd: nobody }), null);
  writeFileSync(join(p.root, "old.js"), "before the session");
  assert.match(hook("session-start", {}).hookSpecificOutput.additionalContext, /Test is at 0%/u);
  assert.equal(hook("stop", {}), null);
  const later = Date.now() / 1000 + 5; writeFileSync(join(p.root, "new.js"), "x"); utimesSync(join(p.root, "new.js"), later, later);
  assert.equal(hook("stop", { stop_hook_active: true }), null); assert.equal(hook("stop", {}, { PROVENBAR_HOOKS: "off" }), null);
  const reply = hook("stop", {}); assert.equal(reply.decision, "block"); assert.match(reply.reason, /1 project file .*new\.js/u);
  assert.equal(hook("stop", {}), null);
  assert.equal(spawnSync(process.execPath, [bin, "hook", "stop"], { input: "not json", encoding: "utf8" }).stdout, "");
});

test("reminders are switched on per project, beside existing settings, and never globally", () => {
  const home = temporary(), root = temporary(), go = (...args) => { const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PROVENBAR_HOME: home } }); assert.equal(status, 0, stderr); return stdout; };
  const claude = join(root, ".claude/settings.local.json"), codex = join(root, ".codex/hooks.json"), json = (path) => JSON.parse(readFileSync(path, "utf8"));
  const mine = { model: "x", hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } };
  spawnSync("git", ["init", "-q"], { cwd: root }); mkdirSync(join(root, ".claude")); writeFileSync(claude, JSON.stringify(mine));
  go("install"); assert.ok(!existsSync(join(home, ".claude/settings.json")) && !existsSync(join(home, ".codex")) && !existsSync(codex));
  assert.match(go("init", "--name", "Test"), /\/hooks/u);
  assert.equal(json(claude).hooks.Stop.length, 2); assert.equal(json(codex).hooks.SessionStart.length, 1); assert.match(json(codex).hooks.Stop[0].hooks[0].command, /\.agents\/skills\/provenbar\/bin/u);
  assert.doesNotMatch(spawnSync("git", ["status", "--short", "-uall"], { cwd: root, encoding: "utf8" }).stdout, /hooks\.json|settings\.local/u);
  assert.doesNotMatch(go("hooks", "on"), /\/hooks/u); assert.equal(json(claude).hooks.Stop.length, 2);
  go("hooks", "off"); assert.deepEqual(json(claude), mine); assert.ok(!existsSync(codex));
  go("hooks", "on"); go("uninstall"); assert.deepEqual(json(claude), mine); assert.ok(!existsSync(codex));
});

test("the page script has no syntax errors", () => {
  const page = readFileSync(new URL("../assets/page.html", import.meta.url), "utf8");
  const scripts = [...page.matchAll(/<script(?![^>]*json)[^>]*>([\s\S]*?)<\/script>/gu)];
  assert.ok(scripts.length); for (const [, code] of scripts) new Script(code);
});

test("text from the ledger cannot become markup", () => {
  const p = project(["</script><script>alert(1)</script>"]);
  p.ok("export", "x.html");
  assert.doesNotMatch(readFileSync(join(p.root, "x.html"), "utf8"), /<script>alert/u);
});

test("scenes that could run or load anything are refused", () => {
  const wrap = (inner) => `<svg viewBox="0 0 1 1">${inner}</svg>`;
  for (const bad of ["<script>1</script>", "<svg:script>1</svg:script>", '<g onload="x"/>', '<g/onclick="x"/>', '<use href="https://x.y/a.svg#b"/>', '<image href="#a"/>', "<foreignObject/>", "<style>@import 'x'</style>", '<rect fill="url(https://x.y)"/>', '<a href="#x"/>', '<set attributeName="href" to="x"/>', '<rect data-at="140"/>']) assert.ok(checkScene(wrap(bad)).problems.length, bad);
  for (const good of ['<use href="#a"/>', '<rect fill="url(#a)" data-at="40"/>', "<style>.a{animation:b 9s}</style><!-- note -->"]) assert.deepEqual(checkScene(wrap(good)).problems, [], good);
});

test("the server is local only, updates live and survives a broken edit", async () => {
  const p = project(["One"]), server = await startServer(p.root, { port: 0, pollMs: 30 });
  try {
    const { port } = new URL(server.url);
    const page = await fetch(server.url);
    assert.equal(page.status, 200); assert.match(page.headers.get("content-security-policy"), /default-src 'none'/u);
    const foreign = await new Promise((done) => get({ host: "127.0.0.1", port, path: "/", headers: { host: "evil.example" } }, (response) => { response.resume(); done(response.statusCode); }));
    assert.equal(foreign, 421);
    assert.equal((await fetch(`${server.url}stop`, { method: "POST" })).status, 405);
    const reader = (await fetch(`${server.url}events`)).body.pipeThrough(new TextDecoderStream()).getReader();
    const until = async (check) => { for (let text = ""; ;) { text += (await reader.read()).value; const line = text.split("\n\n").filter((part) => part.startsWith("data: ")).at(-1); if (line) try { const data = JSON.parse(line.slice(6)); if (check(data)) return data; } catch { /* partial */ } } };
    await until((data) => data.view.score === 0);
    p.ok("built", "a-1"); await until((data) => data.view.score === 40);
    writeFileSync(join(p.root, ".provenbar/progress.json"), "{ broken");
    const broken = await until((data) => data.problem); assert.equal(broken.view.score, 40);
  } finally { await server.close(); }
});

test("install is repeatable, links Claude Code and never replaces someone else's skill", () => {
  const home = temporary(), env = { ...process.env, PROVENBAR_HOME: home };
  const go = (action) => spawnSync(process.execPath, [bin, action], { env, encoding: "utf8" });
  const works = (action) => { const { status, stderr } = go(action); assert.equal(status, 0, stderr); };
  for (let round = 0; round < 2; round++) works("install");
  assert.ok(existsSync(join(home, ".claude/skills/provenbar/SKILL.md")) && existsSync(join(home, ".agents/skills/provenbar/bin/provenbar.mjs")));
  works("uninstall"); assert.ok(!existsSync(join(home, ".agents/skills/provenbar")));
  mkdirSync(join(home, ".agents/skills/provenbar"), { recursive: true }); writeFileSync(join(home, ".agents/skills/provenbar/SKILL.md"), "mine");
  assert.notEqual(go("install").status, 0); assert.equal(readFileSync(join(home, ".agents/skills/provenbar/SKILL.md"), "utf8"), "mine");
});
