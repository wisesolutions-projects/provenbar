// The scene is an SVG drawn for one project. It is data, never code: anything that could run or load is refused.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FOLDER } from "./ledger.mjs";

const RULES = [
  [/<!(?!--)|<\?(?!xml\s)/iu, "a doctype, entity or processing instruction"],
  [/<\s*\/?\s*(?:[\w-]+:)?(?:script|foreignObject|iframe|object|embed|audio|video|image|a|link|meta|base|handler|listener)\b/iu, "an element that can run code, link out or load files"],
  [/[\s"'/]on[a-z]+\s*=/iu, "an event handler"],
  [/(?:href|src)\s*=\s*(?!\s*["']#)/iu, "a link to something outside the drawing"],
  [/attributeName\s*=\s*["']?\s*(?:xlink:)?(?:href|on)/iu, "an animated link or handler"],
  [/@import|javascript:|expression\s*\(|\\/iu, "an import or script in its styles"],
  [/url\(\s*(?!["']?#)/iu, "a url() pointing outside the drawing"],
];

export function checkScene(svg) {
  const problems = [];
  if (!/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/u.test(svg) || !/<\/svg>\s*$/u.test(svg)) problems.push("It must be one complete <svg> element.");
  if (Buffer.byteLength(svg) > 200_000) problems.push("It is larger than 200 KB.");
  if (!/<svg[^>]*\sviewBox=/u.test(svg)) problems.push("The <svg> needs a viewBox.");
  for (const [pattern, what] of RULES) if (pattern.test(svg)) problems.push(`It contains ${what}.`);
  const steps = [...svg.matchAll(/\sdata-at=["']([^"']*)["']/gu)].map((match) => Number(match[1]));
  if (steps.some((step) => !(step >= 0 && step <= 100))) problems.push("Every data-at must be a number from 0 to 100.");
  const advice = [];
  if (new Set(steps).size < 5) advice.push("Use at least five different data-at steps so the drawing visibly grows with the project.");
  if (!/<animate|animation\s*:|@keyframes/u.test(svg)) advice.push("Nothing moves yet. Add one slow, looping movement.");
  return { problems, advice, steps };
}

const fallback = () => readFileSync(new URL("../assets/default-scene.svg", import.meta.url), "utf8");

export function loadScene(root) {
  let svg;
  try { svg = readFileSync(join(root, FOLDER, "scene.svg"), "utf8"); } catch { return { svg: fallback(), own: false, problems: [] }; }
  const { problems } = checkScene(svg);
  return problems.length ? { svg: fallback(), own: false, problems } : { svg, own: true, problems };
}
