<h1 align="center">Provenbar</h1>

<p align="center"><strong>A progress page for your Claude Code and Codex projects.<br>The number only moves when there is proof.</strong></p>

<p align="center"><img src="docs/provenbar.gif" width="860" alt="A progress page. As the percentage climbs from 0 to 100, an architectural drawing of a London clinic builds itself floor by floor."></p>

Ask a coding agent how far along your project is and you get a confident guess. Provenbar replaces the guess with a page on your own machine. Every item has to earn its credit: a check that ran and passed, then a real person saying yes.

And the drawing at the top? Your agent looks at your project and draws it for you. It builds itself as the work gets done.

## What people use it for

- **Showing a client where things stand.** Ask for a copy and send one file. They open it in any browser, with nothing to install, and see the same page without your internal notes.
- **Keeping a team on the same page.** Commit the `.provenbar` folder. Everyone who pulls the project opens the same plan, the same proof and the same number.
- **Switching between agents.** Claude Code and Codex read and update the same record, so a new session knows what is done and what still needs checking.
- **Answering "are we nearly there?"** Bring it to a weekly call, or send it to a manager or an investor. Every percent has a reason behind it.
- **Your own projects.** See what is finished, what only looks finished, and what is waiting on you.

The live page stays on your machine. What you send is a copy from that moment, so send a new one when there is news.

## Every project gets its own drawing

Six made-up projects. The page is the same; the drawing, colours and movement belong to each one.

| | |
| --- | --- |
| ![A bakery shopfront builds up, then its windows light](docs/gallery/corner-bakery.gif)<br>**Corner Bakery**, online cake orders | ![A control tower rises beside a terminal while a plane climbs away](docs/gallery/flight-tracker.gif)<br>**Skyboard**, a live departures board |
| ![A lighthouse goes up on its rock and starts to sweep its beam](docs/gallery/harbour-tours.gif)<br>**Harbour Tours**, boat trip bookings | ![A glasshouse fills with plants as its glass goes in](docs/gallery/fernhouse-plants.gif)<br>**Fernhouse**, stock for a plant nursery |
| ![An observatory opens its dome as stars turn overhead](docs/gallery/star-atlas.gif)<br>**Star Atlas**, a photograph catalogue | ![A London clinic is built floor by floor](docs/gallery/linden-street.gif)<br>**Linden Street Dental**, clinic bookings |

## Install

Paste this into Claude Code or Codex:

```
Install this skill for me: https://github.com/wisesolutions-projects/provenbar
```

Or run it yourself. You need [Node.js](https://nodejs.org) 20 or newer and Git.

```bash
npx -y github:wisesolutions-projects/provenbar install
```

Then open a new session in any project and say:

```
Track this project with Provenbar.
```

Your agent writes the plan, draws the scene and gives you a localhost link. The page updates by itself while the work goes on.

## How the number works

| Stage | Counts | What it takes |
| --- | ---: | --- |
| Planned | 0% | It is in the plan |
| Being built | 15% | Work has started |
| Built | 40% | It is written, nobody has checked it |
| Tested | 60% | A recorded check |
| Working for real | 85% | A recorded check with real data or real users |
| Accepted | 100% | A named person said yes |

Each item is small, medium or large, and bigger items count for more. The percentage is the filled area of the chart on the page, so you can see exactly where it comes from.

What keeps it honest:

- **No proof, no credit.** An item marked "accepted" without a person behind it falls back to the last stage it can prove.
- **Failed checks take credit away.** If a check that used to pass now fails, the number drops.
- **Proof goes out of date.** Provenbar remembers the files a check covered and flags the item when they change.
- **New work counts.** Finding more to do lowers the percentage, and the page shows how the original plan is doing next to it.
- **Changed code loses its credit.** When files change after a check, that item drops back until a check passes again.
- **Empty checks are refused.** `echo ok`, a linter, a build, or a test run that matched no test earns nothing.
- **It rounds down, and 100% means finished.** The total stops at 99% until every item is accepted, the plan has been compared with the brief, and a named person closes the project.
- **It questions itself.** `provenbar doctor` recalculates with every item weighted equally and warns when the number leans on estimates.

What it cannot do: know about work nobody wrote down, or judge whether a test is a good one. It makes both visible instead of hiding them.

It cannot stop an agent from choosing a weak check. It does record what was run, so you can see it.

## It keeps itself current

Starting Provenbar in a project switches on two small reminders for Claude Code and Codex, in that project only. One tells a new session where things stand. The other speaks up at the end of a turn when files changed but the page did not, at most once every ten minutes. Installing the skill alone changes no settings. `provenbar hooks off` removes them. Codex asks you to trust them once: open it in the project and type `/hooks`.

## What else the page shows

- **How long, how big, how much AI.** Days since the start, everything the project takes up on disk, and the tokens Claude Code and Codex used in that folder. Click the size to see how much was made for the project and how much is libraries, build output and history. Click the tokens to see which models used them and what they would cost at public prices. That is an estimate, not a bill: a subscription costs a different amount. The dollar value stays out of client copies unless you ask for it. Tokens are read from the session logs on your machine, and the prices come from [a dated list](assets/prices.json) taken from the official Anthropic and OpenAI pages. Token totals include context the agent re-reads, which is most of the number. Both tools delete old logs, so the page says which date it counts from.
- **What it is built with.** The services in use, in plain words.
- **What is waiting on someone**, and what changed recently.

You can leave any of the first two out of client copies.

## Useful things to say

- "How far along are we?"
- "What still has no proof?"
- "I tried the refund screen and it works. Mark it accepted by me."
- "Make a copy I can send to my client."

The client copy is a single HTML file that works offline. It leaves out item ids, check details and internal notes. Read it before you send it.

## Commands

Your agent runs these for you, but they are yours too. In a clone, use `node bin/provenbar.mjs`.

```bash
provenbar init --name "Corner Bakery"
provenbar area shop "Online shop"
provenbar add shop "Order a cake for Saturday" --size l --files src/orders
provenbar prove shop-1 -- npm test -- orders
provenbar accept shop-1 --by "Maria"
provenbar serve
```

`provenbar help` lists the rest.

## Try the examples

```bash
git clone https://github.com/wisesolutions-projects/provenbar
cd provenbar
npm run demo
```

For another one, name its folder: `node bin/provenbar.mjs serve --root examples/flight-tracker`.

## Make it yours

- **The drawing** is `.provenbar/scene.svg` in your project. [How to draw one](references/scene.md).
- **Colours, stages and their credit** live in `.provenbar/progress.json`.
- **The page** is one file, [assets/page.html](assets/page.html). There are no packages to install and no build step.

## Privacy

Everything stays on your machine. The page answers only on localhost, loads nothing from the internet and sends nothing anywhere. Your plan is a plain file in your project, so you decide whether to commit it. `prove` hides common key and password patterns before saving a command, but do not rely on that: keep secrets out of check commands.

## For agents installing this

Run `npx -y github:wisesolutions-projects/provenbar install`. It copies the skill to `~/.agents/skills/provenbar` for Codex and links it at `~/.claude/skills/provenbar` for Claude Code. It adds no hooks. Those are added per project by `init`, and only when the user asks to track that project. It changes no settings and refuses to replace a different skill with the same name. Run the same command to update. To remove it, use `uninstall` in place of `install`; project data is left alone. Tell the user to start a new session afterwards.

## Contributing

Issues and pull requests are welcome. Run `npm test` before you open one.

[MIT](LICENSE). The [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk) font is included under the SIL Open Font License.
