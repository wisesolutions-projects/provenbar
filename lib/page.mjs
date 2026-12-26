import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadScene } from "./scene.mjs";
import { buildView } from "./view.mjs";

const asset = (name) => new URL(`../assets/${name}`, import.meta.url);
const inert = (value) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
const escape = (value) => value.replace(/[&<>"]/gu, (char) => `&#${char.charCodeAt(0)};`);

export function renderPage(root, ledger, { full = true, live = false, now } = {}) {
  const nonce = randomBytes(16).toString("base64");
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src ${live ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'`;
  const values = {
    CSP: csp, NONCE: nonce, TITLE: escape(`${ledger.project.name} progress`),
    FONT: readFileSync(asset("familjen-grotesk.woff2")).toString("base64"),
    THEME: Object.entries(ledger.theme).map(([key, value]) => `--${key}:${value}`).join(";"),
    DATA: inert({ view: buildView(root, ledger, { full, now }), scene: loadScene(root).svg, live }),
  };
  const html = readFileSync(asset("page.html"), "utf8").replace(/__([A-Z]+)__/gu, (token, key) => values[key] ?? token);
  return { html, csp };
}
