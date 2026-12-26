// Rebuilds the five smaller fictional examples. Their drawings are kept as they are. Usage: node examples/make-gallery.mjs
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ledgerPath, newLedger, update, writeLedger } from "../lib/ledger.mjs";

// Each item: title, size, and how far it got: 0 planned, 1 being built, 2 built, 3 tested, 4 working for real, 5 accepted.
const projects = {
  "corner-bakery": { name: "Corner Bakery", about: "Online orders for a fictional bakery", person: "Rosa Field", theme: { sky: "#f4e8da", paper: "#fffdf9", ink: "#3a231b", accent: "#9a4a35" },
    stack: [["Astro", "Shop website"], ["Stripe", "Payments"], ["Resend", "Order emails"], ["SQLite", "Orders"]],
    areas: { shop: ["Online shop", [["Browse today's bread and cakes", "m", 5], ["Order a cake for a chosen day", "l", 5], ["Pay by card", "m", 5], ["Mark something as sold out", "s", 4]]], kitchen: ["Kitchen", [["Print the baking list for the morning", "m", 5], ["Stop orders when the day is full", "m", 4], ["Weekly total of flour needed", "s", 2]]], launch: ["Opening", [["Move the menu over", "s", 4], ["Switch the website address", "s", 0]]] } },
  "flight-tracker": { name: "Skyboard", about: "A live departures board for a fictional airfield", person: "Theo Marsh", theme: { sky: "#e1e9ef", paper: "#ffffff", ink: "#1b2c40", accent: "#2c608a" },
    stack: [["SvelteKit", "Departures board"], ["TimescaleDB", "Flight history"], ["ADS-B feed", "Aircraft positions"], ["MapLibre", "Map"]],
    areas: { board: ["Departures board", [["Show the next twelve flights", "m", 5], ["Update without reloading", "l", 4], ["Show delays and gate changes", "m", 4]]], map: ["Map", [["Draw aircraft in real time", "l", 3], ["Follow one flight", "m", 2], ["Replay the last hour", "m", 0]]], alerts: ["Alerts", [["Message staff when a flight is late", "m", 2], ["Quiet hours", "s", 0]]] } },
  "harbour-tours": { name: "Harbour Tours", about: "Boat trip bookings for a fictional harbour", person: "Ines Calder", theme: { sky: "#e0eae9", paper: "#ffffff", ink: "#17323a", accent: "#22707a" },
    stack: [["Django", "Booking site"], ["PostgreSQL", "Trips and seats"], ["Tide tables", "Safe sailing times"], ["SumUp", "Card reader"]],
    areas: { trips: ["Trips", [["List trips with free seats", "m", 5], ["Book seats for a family", "l", 5], ["Cancel for bad weather and tell everyone", "l", 4]]], quay: ["On the quay", [["Check people in by name", "m", 5], ["Take a card payment", "m", 3], ["Passenger list for the skipper", "s", 5]]], season: ["New season", [["Load the summer timetable", "m", 1], ["Gift vouchers", "m", 0]]] } },
  "fernhouse-plants": { name: "Fernhouse", about: "Stock and care reminders for a fictional plant nursery", person: "Noor Hale", theme: { sky: "#e8f0e4", paper: "#fdfefb", ink: "#203a2c", accent: "#3d7450" },
    stack: [["Laravel", "Stock system"], ["MySQL", "Plants and orders"], ["Soil sensors", "Moisture readings"]],
    areas: { stock: ["Stock", [["Count plants with a phone", "l", 5], ["Print labels", "s", 5], ["Warn when a plant runs low", "m", 5]]], care: ["Care", [["Watering list for each house", "m", 5], ["Read the soil sensors", "l", 4], ["Frost warning the night before", "m", 4]]], sales: ["Sales", [["Trade orders", "m", 4], ["Monthly report", "s", 5]]] } },
  "star-atlas": { name: "Star Atlas", about: "A catalogue of night-sky photographs from a fictional observatory", person: "Dr Lena Orr", theme: { sky: "#e6e5f0", paper: "#fefeff", ink: "#24244a", accent: "#57599a" },
    stack: [["FastAPI", "Catalogue"], ["PostgreSQL", "Star positions"], ["Astropy", "Coordinates"], ["S3", "Photographs"]],
    areas: { archive: ["Archive", [["Import the 1960s glass plates", "l", 5], ["Find a photograph by star", "l", 5], ["Download the original scan", "s", 5]]], sky: ["Sky map", [["Turn the sky to any date", "l", 5], ["Mark known comets", "m", 4], ["Compare two nights", "m", 5]]], public: ["Public site", [["Tonight's sky for visitors", "m", 5], ["Book an open evening", "m", 5]]] } },
};
const names = ["planned", "building", "built", "tested", "live", "accepted"], day = (number, hour = 10) => new Date(Date.UTC(2026, 10, number, hour, 12));
for (const [folder, project] of Object.entries(projects)) {
  const root = fileURLToPath(new URL(`./${folder}`, import.meta.url)), ledger = newLedger({ name: project.name, client: "", about: project.about, timezone: "Europe/London" });
  rmSync(ledgerPath(root), { force: true });
  Object.assign(ledger, { theme: project.theme }); ledger.project.started = "2026-11-02"; ledger.project.stack = project.stack.map(([name, use]) => ({ name, use }));
  writeLedger(root, ledger); writeFileSync(join(root, ".provenbar", ".gitignore"), ".lock/\n*.tmp\nserver.log\nfacts.json\n");
  const plan = Object.entries(project.areas).flatMap(([area, [, items]]) => items.map(([title, size, level], index) => ({ id: `${area}-${index + 1}`, area, title, size, level, index })));
  update(root, (draft, at) => {
    for (const [id, [title]] of Object.entries(project.areas)) draft.areas.push({ id, title, summary: "", next: "" });
    draft.items.push(...plan.map(({ id, area, title, size }) => ({ id, area, title, size, stage: "planned", files: [], addedAt: at, proof: [] })));
    draft.baseline = { at, ids: plan.map(({ id }) => id) };
  }, day(2));
  const moves = plan.flatMap(({ id, area, level, index }) => Array.from({ length: level }, (_, step) => ({ id, area, step: step + 1, order: step * 3 + index }))).sort((a, b) => a.order - b.order || a.step - b.step);
  moves.forEach(({ id, area, step }, index) => update(root, (draft, at) => {
    const item = draft.items.find((entry) => entry.id === id), stage = draft.stages[step];
    item.stage = names[step];
    if (stage.proof !== "none") item.proof.push({ stage: stage.id, at, kind: step === 5 ? "person" : step === 3 ? "command" : "note", detail: step === 5 ? "" : step === 3 ? `npm test -- ${area}` : "Tried with real data on a phone and a laptop", ...(step === 5 ? { by: project.person } : {}) });
    draft.log.push({ at, text: `${item.title}: ${stage.name.toLowerCase()}`, share: true });
  }, day(3 + Math.floor(index * 24 / moves.length), 9 + index % 8)));
}
