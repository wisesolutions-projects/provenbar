// Rebuilds the main fictional example. The other five are smaller: see make-gallery.mjs. Usage: node examples/make-example.mjs
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ledgerPath, newLedger, update, writeLedger } from "../lib/ledger.mjs";

const root = fileURLToPath(new URL("./linden-street", import.meta.url));
rmSync(ledgerPath(root), { force: true });
const ledger = newLedger({ name: "Linden Street Dental", client: "", about: "A booking system for a fictional clinic", timezone: "Europe/London" });
ledger.theme = { sky: "#e3e9e9", paper: "#ffffff", ink: "#152a33", accent: "#1c5a66" };
ledger.project.started = "2026-11-02";
ledger.project.stack = [["Next.js", "Booking site"], ["PostgreSQL", "Database"], ["Stripe", "Deposits, not live yet"]].map(([name, use]) => ({ name, use }));
const plan = {
  booking: ["Online booking", "Patients can pick a treatment, a dentist and a time.", "Try it with the clinic's real opening hours.", [["Choose a treatment and a dentist", "m", 5], ["See free times for the week", "l", 5], ["Book without creating an account", "l", 4], ["Move or cancel a booking", "m", 4], ["Join a waiting list", "s", 1]]],
  messages: ["Reminders and messages", "Confirmation emails go out and arrive.", "Agree the wording of the text reminders.", [["Email when a booking is made", "m", 5], ["Text reminder the day before", "m", 3, "Linden Street", "Approve the reminder wording"], ["Follow-up after a missed visit", "s", 0]]],
  desk: ["Front desk", "Reception can run a full day from one screen.", "Add walk-in patients.", [["Day view for every dentist", "l", 4], ["Check a patient in", "m", 4], ["Add a walk-in patient", "m", 2], ["Print the day list", "s", 3]]],
  payments: ["Deposits and payments", "Deposits work with test cards.", "Connect the clinic's own card account.", [["Take a deposit when booking", "l", 3, "Linden Street", "Open the card payment account"], ["Refund a cancelled booking", "m", 2], ["Daily takings summary", "m", 0]]],
  launch: ["Going live", "Not started.", "Choose the opening date.", [["Move over existing patients", "l", 0], ["Train the reception team", "m", 0], ["Switch on for real patients", "m", 0]]],
};
writeLedger(root, ledger);
const day = (number, hour = 10) => new Date(Date.UTC(2026, 10, number, hour, 12));
update(root, (draft, at) => {
  for (const [id, [title, summary, next, items]] of Object.entries(plan)) {
    draft.areas.push({ id, title, summary, next });
    items.forEach(([name, size], index) => draft.items.push({ id: `${id}-${index + 1}`, area: id, title: name, size, stage: "planned", files: [], addedAt: at, proof: [] }));
  }
  draft.baseline = { at, ids: draft.items.map((item) => item.id).filter((id) => id !== "booking-5" && id !== "desk-4") };
}, day(2));
const moves = Object.entries(plan).flatMap(([id, [, , , items]]) => items.flatMap(([, , level], index) => Array.from({ length: level }, (_, step) => ({ id: `${id}-${index + 1}`, step: step + 1, order: step * 3 + index }))));
moves.sort((a, b) => a.order - b.order || a.step - b.step);
const names = ["", "building", "built", "tested", "live", "accepted"];
moves.forEach(({ id, step }, index) => update(root, (draft, at) => {
  const item = draft.items.find((entry) => entry.id === id), stage = draft.stages[step];
  item.stage = names[step];
  if (stage.proof !== "none") item.proof.push({ stage: stage.id, at, kind: step === 5 ? "person" : step === 3 ? "command" : "note", detail: step === 5 ? "" : step === 3 ? `npm test -- ${id}` : "Tried on the staging site with a phone and a laptop", ...(step === 5 ? { by: "Dr Amara Lind" } : {}) });
  draft.log.push({ at, text: `${item.title}: ${stage.name.toLowerCase()}`, share: true });
}, day(3 + Math.floor(index * 24 / moves.length), 9 + index % 8)));
update(root, (draft, at) => {
  for (const [id, [, , , items]] of Object.entries(plan)) items.forEach(([, , , on, reason], index) => {
    if (!on) return;
    const item = draft.items.find((entry) => entry.id === `${id}-${index + 1}`);
    item.blocked = { on, reason, at };
    draft.log.push({ at, text: `${item.title}: waiting on ${on}. ${reason}`, share: true });
  });
}, day(27, 15));
