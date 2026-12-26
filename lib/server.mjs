import { createServer } from "node:http";
import { statSync } from "node:fs";
import { join } from "node:path";
import { FOLDER, ledgerPath, readLedger } from "./ledger.mjs";
import { factsPath } from "./facts.mjs";
import { renderPage } from "./page.mjs";
import { buildView } from "./view.mjs";

export const HOST = "127.0.0.1", FIRST_PORT = 4170, PORTS = 30;

const stamp = (path) => { try { const { mtimeMs, size } = statSync(path); return `${mtimeMs}:${size}`; } catch { return "none"; } };

export async function identify(port) {
  try {
    const response = await fetch(`http://${HOST}:${port}/whoami`, { signal: AbortSignal.timeout(700) });
    const body = await response.json();
    return body.app === "provenbar" ? body : null;
  } catch { return null; }
}

export async function findRunning(root) {
  const ports = Array.from({ length: PORTS }, (_, index) => FIRST_PORT + index);
  const found = await Promise.all(ports.map(async (port) => ({ port, who: await identify(port) })));
  return found.find(({ who }) => who?.root === root)?.port ?? null;
}

export async function startServer(root, { port, pollMs = 1000, staleMs = 20000 } = {}) {
  let ledger = readLedger(root), problem = null, sent = "", nextStale = 0;
  const clients = new Set();
  const files = () => `${stamp(ledgerPath(root))} ${stamp(factsPath(root))}`, sceneFile = () => stamp(join(root, FOLDER, "scene.svg"));
  let seen = files(), scene = sceneFile();
  const message = () => {
    const { builtAt, ...view } = buildView(root, ledger);
    return JSON.stringify({ view, problem, scene, theme: ledger.theme });
  };

  const server = createServer((request, response) => {
    const { port: actual } = server.address();
    const send = (status, type, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "no-referrer", ...headers });
      response.end(body);
    };
    // Refusing other host names stops a website from reaching this page through DNS tricks.
    if (![`${HOST}:${actual}`, `localhost:${actual}`].includes(request.headers.host)) return send(421, "text/plain", "Open this page on localhost.");
    const path = request.url.split("?")[0];
    try {
      if (request.method === "POST" && path === "/stop" && request.headers["x-provenbar"] === "stop") { send(200, "text/plain", "stopped"); void close(); return; }
      if (request.method !== "GET") return send(405, "text/plain", "Only GET is supported.", { Allow: "GET" });
      if (path === "/whoami") return send(200, "application/json", JSON.stringify({ app: "provenbar", root }));
      if (path === "/") { const { html, csp } = renderPage(root, ledger, { live: true }); return send(200, "text/html", html, { "Content-Security-Policy": csp }); }
      if (path === "/events") {
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        response.write(`data: ${message()}\n\n`);
        clients.add(response);
        response.on("close", () => clients.delete(response));
        return;
      }
      send(404, "text/plain", "Not found.");
    } catch (error) {
      console.error(error);
      if (!response.headersSent) send(500, "text/plain", "The page could not be built. Run: provenbar doctor"); else response.end();
    }
  });

  const candidates = port === undefined ? Array.from({ length: PORTS }, (_, index) => FIRST_PORT + index) : [port];
  for (const [index, candidate] of candidates.entries()) {
    try {
      await new Promise((ready, failed) => { server.once("error", failed); server.listen(candidate, HOST, () => { server.off("error", failed); ready(); }); });
      break;
    } catch (error) { if (error.code !== "EADDRINUSE" || index === candidates.length - 1) throw error; }
  }

  const timer = setInterval(() => {
    const current = files(), drawing = sceneFile();
    const changed = current !== seen || drawing !== scene;
    if (current !== seen) {
      seen = current;
      // A broken edit never blanks the page: the last good version stays, with a warning.
      try { ledger = readLedger(root); problem = null; } catch (error) { problem = error.message; }
    }
    scene = drawing;
    if (!clients.size || (!changed && Date.now() < nextStale)) return;
    nextStale = Date.now() + staleMs;
    let next;
    try { next = message(); } catch (error) { console.error(error.message); return; }
    if (next === sent) { for (const client of clients) client.write(": still here\n\n"); return; }
    sent = next;
    for (const client of clients) client.write(`data: ${next}\n\n`);
  }, pollMs);

  let closing;
  const close = () => closing ??= new Promise((done) => {
    clearInterval(timer);
    for (const client of clients) client.end();
    server.close(done);
    setTimeout(() => server.closeAllConnections(), 100).unref();
  });
  return { url: `http://${HOST}:${server.address().port}/`, close };
}
