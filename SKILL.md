---
name: provenbar
description: Track a project's real progress on a localhost page whose percentage only moves when there is proof. Use when the user asks for Provenbar, a progress page or a tracker, or when working in a project that already has a .provenbar folder. Do not set it up in a project unless the user asked for it there.
---

# Provenbar

A progress page for one project. The plan lives in `.provenbar/progress.json` inside that project. Change it only with the command below, never by hand, so that locking, history and proof stay correct.

```
node "<folder of this SKILL.md>/bin/provenbar.mjs" <command>
```

`provenbar` below means that command. Run it from the project folder, or add `--root PATH`. Run `provenbar help` for every option.

## First time in a project

1. Look for `.provenbar/progress.json`. If it exists, run `provenbar status` and continue from there.
2. Read the project's brief, code and docs. Run `provenbar init --name "..." --about "..."`, adding `--client` when it is for someone. This also switches on two reminders, in this project only: one tells a new session where things stand, the other speaks up at the end of a turn when files changed but the page did not. Pass on what it says about Codex, which asks the user to trust them once.
3. Create 3 to 12 areas a non-technical reader would recognise, then add items to each.
   - One item is one thing a person can do or see, such as "Refund a cancelled booking". It is not a task such as "refactor the API".
   - Include the unglamorous work: real data, error cases, moving content over, going live. A plan without it reads far too high.
   - Size is relative effort: `s`, `m` or `l`. If something is bigger than `l`, split it.
   - Set `--files` to the files or folders the item depends on, as soon as they exist. This is how the page notices proof that has gone out of date.
   - Then go through the brief line by line. Every promise in it needs an item. Record that with `provenbar scope --files brief.md`, or `--note "..."` when the brief was a conversation. Repeat it whenever the brief or the plan changes.
4. Draw the scene. Read [references/scene.md](references/scene.md).
5. List the services with `provenbar stack "Next.js: website" "Supabase: database and login"`. Three to six, in words the client understands, read from the project's real dependencies. Add "not live yet" to anything planned or unconnected.
6. Run `provenbar facts`. It measures the start date, file size and tokens used by Claude Code and Codex. If work began before the first commit, set it with `--started 2026-08-14`.
7. Run `provenbar serve --background` and give the user the link.

If work already exists, start those items at the stage you can prove now, not the stage they are said to be at.

## While working

| What happened | Command |
| --- | --- |
| You began an item | `start ITEM` |
| It is written but unchecked | `built ITEM` |
| A check can prove it | `prove ITEM -- npm test -- booking` |
| Only a look can prove it | `prove ITEM --note "Booked a visit at 375px wide; the email arrived"` |
| It worked with real data, real accounts or real users | `prove ITEM --stage live --note "..."` or `-- COMMAND` |
| The user said this item is done | `accept ITEM --by "Their name"` |
| It broke, or was wrong | `reopen ITEM --reason "..."` |
| Someone else must act | `wait ITEM --on "Who" --reason "What is needed"` |
| New work was discovered | `add AREA "..."` straight away, even though the number drops |
| It is no longer wanted | `drop ITEM --reason "..."` |

Update after each finished piece of work, not in a batch at the end. When an area changes meaningfully, refresh its two sentences: `area ID --summary "..." --next "..."`.

When a reminder asks about changed files, answer it with the truth: record what really moved, or change nothing. `provenbar hooks off` stops the reminders here.

## Reaching 100%

The total stops at 99% until all of this is true: every item is accepted, no accepted code changed without a new check, the plan matches the brief, and a person said the whole project is done. Then run `finish --by "Their name"`.

## Rules that keep the number honest

- Proof covers the files as they were. When they change, the item loses that credit until a check passes again, so set `--files` narrowly and correctly.

- Never run `accept` because tests pass, because the user was silent, or because they liked something else. It needs that person's clear yes to that item.
- The command given to `prove` must actually exercise the item. The tool refuses `echo`, linters, builds and test runs that matched no test. An unrelated test is not proof either, and only you can catch that.
- A synthetic or staging check is `tested`. Only real conditions are `live`.
- Do not shrink sizes, drop items or merge items to raise the number.
- If a check fails, leave the drop visible and fix the work.
- Before reporting progress, run `provenbar doctor` and deal with what it finds. It also tests whether the number leans on your size estimates.

## Writing for the reader

Titles, summaries, waiting reasons and shared notes appear in client copies. Use the client's words. Leave out file names, ticket numbers, people's private details and secrets. Never put a credential in a `prove` command.

## Sending progress to someone

`provenbar export progress.html` saves one self-contained file without ids, proof details or internal notes. Read it before it is sent. `--full` keeps the internal details, so it is for the team only.

The copy shows days, size, tokens and stack. If the user would rather not show one of them to the client, run `provenbar facts --hide tokens`. The dollar estimate is left out of client copies; add it with `--show cost` only when the user asks for that. A client copy carries no dates on recent changes, so a quiet week does not read as a stopped project. If someone asks when work last moved, tell them the truth.
