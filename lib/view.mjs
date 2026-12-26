// Turns the ledger into exactly what the page is allowed to show.
import { describeFacts } from "./facts.mjs";
import { SIZES, activeItems, isFinished, isStale, proofFor, provenStage, score, stageIndex } from "./ledger.mjs";

const KIND = { command: "Check passed", note: "Reported", person: "Confirmed" };

export function buildView(root, ledger, { full = true, now = new Date() } = {}) {
  const items = activeItems(ledger), last = ledger.stages.length - 1;
  const proven = new Map(items.map((item) => [item.id, provenStage(ledger, item)]));
  const totalWeight = items.reduce((sum, item) => sum + SIZES[item.size], 0);
  const describe = (item) => {
    const index = proven.get(item.id), proof = proofFor(item, ledger.stages[index]);
    return {
      title: item.title, stage: index, size: item.size, stale: isStale(ledger, item),
      waiting: item.blocked ? { on: item.blocked.on, reason: item.blocked.reason } : null,
      ...(full ? {
        id: item.id, claimed: stageIndex(ledger, item.stage),
        proof: proof ? { label: KIND[proof.kind], detail: proof.detail, by: proof.by, at: proof.at } : null,
      } : {}),
    };
  };
  const original = ledger.baseline ? items.filter((item) => ledger.baseline.ids.includes(item.id)) : [];
  const log = ledger.log.filter((entry) => full || entry.share);
  return {
    full, builtAt: now.toISOString(), updatedAt: full ? ledger.log.at(-1)?.at ?? null : null,
    project: { name: ledger.project.name, client: ledger.project.client, about: ledger.project.about, timezone: ledger.project.timezone }, facts: describeFacts(root, ledger, { full, now }), score: score(ledger), finished: isFinished(ledger), accepted: [...proven.values()].filter((index) => index === last).length,
    items: items.length, dropped: ledger.items.length - items.length,
    stages: ledger.stages.map((stage, index) => {
      const here = items.filter((item) => proven.get(item.id) === index);
      return { name: stage.name, credit: stage.credit, proof: stage.proof, items: here.length, share: totalWeight ? here.reduce((sum, item) => sum + SIZES[item.size], 0) / totalWeight : 0 };
    }),
    scope: ledger.baseline && ledger.baseline.ids.length !== items.length && original.length ? { at: ledger.baseline.at, then: ledger.baseline.ids.length, score: score(ledger, original) } : null,
    areas: ledger.areas.map((area) => {
      const own = items.filter((item) => item.area === area.id);
      return { id: area.id, title: area.title, summary: area.summary ?? "", next: area.next ?? "", score: score(ledger, own), items: own.map(describe) };
    }).filter((area) => area.items.length),
    recent: log.slice(-8).reverse().map(({ at, text, share }) => full ? { at, text } : { text: typeof share === "string" ? share : text }),
    history: ledger.history,
  };
}
