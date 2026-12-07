# Spine

Spine is a complete software development methodology for Claude Code, built on a
context-isolated subagent engine with disciplines enforced in tooling, not willpower.

## Quickstart

Give your agent Spine: [Claude Code](#install).

## How it works

It starts the moment you ask for anything that touches code. Spine's bootstrap fires at
session start, and the `framing` skill hard-gates before a single line is written — it
doesn't jump into code, it grills you one question at a time, tags each with its own honest
confidence (0–100%), asks the lowest-confidence ones first, and stops once the design is
~95% settled. Everything above that gets stated as an assumption instead of spending a
question on it.

Once you approve the design, your agent writes a plan explicit enough for a skilled
engineer with no context and questionable taste to follow — exact interfaces, TDD from the
start, one task per reviewable unit.

Say go, and a **controller** takes over: dispatching a fresh, isolated subagent per task,
reviewing each one's spec compliance and code quality before moving on, and never trusting
a subagent's own report over the actual diff. It runs for hours without stopping unless it
hits a real blocker. When every task is done, one more subagent reviews the *entire* branch
on the most capable model available — the only backstop that catches what per-task review
structurally can't.

None of this is advisory. A design that isn't approved, a config contract that isn't pinned
and asserted, a merge without a passing review on record — all three are blocked at the tool
level, not just written down somewhere. A gate that depends on someone remembering it isn't
a gate.

## Install

```
/plugin marketplace add CodeByLiad/spine
/plugin install spine@spine-marketplace
```
Restart the session. (Private repo — installers need access granted on `CodeByLiad/spine`.)

**Local development** (working on Spine itself, no GitHub round-trip):
```
/plugin marketplace add /path/to/Spine Plugin
/plugin install spine@spine-marketplace
```

> **Conflict:** Spine absorbs Superpowers — running both clashes (duplicate bootstraps,
> duplicate skill names, Superpowers' `brainstorming` still auto-firing alongside Spine's
> `framing`). Disable `superpowers` before using Spine (`/plugin` → manage → disable).

## The Basic Workflow

1. **framing** — Fires before any code. Grills one confidence-tagged question at a time,
   pins the `.spine/config.md` cross-cutting contract, hard-gates on your approval.
2. **using-git-worktrees** — Fires after approval. Isolated workspace on a new branch,
   clean-baseline verified, FRAME approval carried forward correctly.
3. **writing-plans** — Fires with an approved design. Bite-sized tasks, exact interfaces,
   seam vocabulary (humans own the interface, the AI fills the implementation).
4. **subagent-driven-dev** + **test-driven-development** — Fires with a plan. Fresh
   `spine-implementer` per task (RED→GREEN→REFACTOR), then `spine-task-reviewer` (tests
   first, two verdicts, findings tagged `[LOGIC]`/`[STYLE]`), then `spine-fix` for findings.
5. **requesting-code-review** — Fires once, after all tasks. One `spine-final-reviewer`
   over the whole branch, most capable model — the only cross-task backstop.
6. **browser-qa** — Fires for user-facing work. Drive the real running app, verify by
   observation, record a receipt. Mandatory dual-product pass for cross-cutting work.
7. **finishing-a-branch** — Fires when everything's clean. Verifies the suite, presents
   merge/PR/keep/discard — merge/push is blocked without a matching review receipt.

**The agent checks for relevant skills before responding to anything.** Mandatory, not
suggested — that's `using-spine`'s own governing rule.

## What's Inside

### Skills Library

**Alignment** — `framing` (confidence-tagged grilling, domain glossary, hard design gate)

**Planning** — `writing-plans` (seam vocabulary, durable interfaces), `config-contract`
(pins and asserts cross-cutting context before task one)

**Isolation** — `using-git-worktrees` (worktree or in-place branch, FRAME-approval
carry-forward, clean-baseline precondition)

**Building** — `subagent-driven-dev` (the engine — fresh subagent per task, two-stage
review, task classifier), `test-driven-development` (RED-GREEN-REFACTOR, no exceptions)

**Debugging** — `systematic-debugging` (root-cause before fix)

**Review** — `requesting-code-review` (whole-branch final pass, tests-read-first,
"do not trust the report")

**QA** — `browser-qa` (real-app verification, dual-product for cross-cutting work)

**Finishing** — `finishing-a-branch` (test verification, shipping discipline, capability
and QA checks, compound/retro)

**Meta** — `using-spine` (governing rules, skill index, named gates, hook-path fallback)

### Agents

`spine-implementer` · `spine-task-reviewer` · `spine-fix` · `spine-final-reviewer` — each
dispatched fresh, fed only what it needs as files, never inheriting session history.

### Named Gates (enforcement, not suggestion)

| Gate | Blocks |
|---|---|
| **Frame Gate** | code writes until FRAME is approved for this branch |
| **Config Gate** | code writes until `.spine/config.md` exists |
| **Assert Gate** | code writes until the config contract is asserted |
| **Review Gate** | `git merge`/`git push` until a passing whole-branch review matches the current tip |
| **Boundary Gate** | writes crossing a configured import-boundary rule |

Each name matches the exact wording in that gate's own deny message — if you got blocked,
this table tells you what you saw.

## Display (live progress band)

A read-only band above the prompt. It observes Spine and changes none of it: no skill, gate,
workflow or ledger format is touched. It lives in `hooks/display/` and loads through the
`modules` entry in `hooks/hooks.json`.

**It shows** (Connected stepper + callout, Clay colours):
- **Line 1:** `◆ NAME`, the name of the git root of the session's folder (else the session's own folder, never the machine name; `claude --debug` logs `spine title: source git-root|session-cwd|none`), upper-case, solid
  Claude orange, clipped at 20 characters with `…`. No plan name. Then at most three pills, whatever the plan size or window width: done
  tasks as one dark-green range (`🗸 1–3`, or `🗸 1` for one task), the current task in orange (`▶ 4`), the tasks
  still to come as one grey range (`5–10`, or `5`). A part with no tasks is left out (nothing done: no green
  pill; last task: no grey pill; all done: just `🗸 1–10`). The green pill is joined to the next by `━━`, the
  orange to the grey by `──`. Then `done/total` with the percent, `◷ ~6m left` (see Time estimates), then
  `memory` with a 10-cell gauge of separate rectangles (`▮▯`, `#-` in ascii mode) and its percent. If done tasks
  are not consecutive, the green range runs from the first done task to the last.
  A blank line sits above the band and another between line 1 and the callout; when height is short they are
  dropped first, the top one before the middle one, before anything else.
- **The callout** under it: no border, every line starts with an orange `▍`. First line `NOW  Task N · <name>`
  with `running 2m · ~4m to go` on its right, then up to 3 rows for the agents working on that task (`◐`,
  agent type, `building`/`checking` and the last tool with a count, elapsed; longest-running first), then one
  muted line `also running: 14 task-reviewer · 3 implementer · ... · /tasks to see all`, grouped by type and
  only when other agents run. An agent belongs to a task when its Agent-tool description contains `Task N`;
  otherwise it counts only in the grouped line.
- **Short window:** a 3-line form (segment track with `▶N`, a `NOW` line, `MEM` plus grouped `AGENTS`).
  **Under 60 columns:** one line. Hidden when there is nothing to show.
- If the band is hidden, click "plugin panel hidden" or press Ctrl+X Ctrl+A to bring it back.

**Time estimates** (`◷ ~6m left` on line 1, `running 2m · ~4m to go` on the NOW line):
- Average duration of the finished tasks, times the tasks left, minus how long the current task has run. Past
  the average the NOW line says `longer than usual` instead of a negative number. Before any task is done,
  line 1 says `estimate after task 1` and the NOW line shows only `running 1m`. Rounded to minutes and marked `~`.
- Durations come from commit times the ledger already names (`Task N: complete (commits a..b, ...)` or
  `[N] DONE ... <sha>`): a task runs from the previous task's last commit to its own last commit; the first
  task runs from its range's base commit `a`. Nothing is added to the ledger and no skill changes.
- Git is read in one `git log --no-walk` process when the set of commits in the ledger changes, never on a
  timer and never in a loop (plus one `git rev-parse --show-toplevel` at session start for the title). If git
  cannot be read, the moments the mod saw each task finish this session stand in, and the current task's
  start is when the mod first saw it active. A task that sat idle overnight counts as long.
- `◷` is drawn as a single cell where the font has it; if yours does not, put `clock: ◔` (or any one or two
  characters) in `.spine/display.md`.

**Where the numbers come from** (it adds no data of its own):
- Plan: the file with the newest date in its name under `docs/spine/plans/`. Total is the
  number of `### Task N:` headings.
- Done: ledger lines in `.spine/progress.md`, in either format (`Task N: complete (...)` or
  `[id] DONE ...`), whose task number exists in that plan. The active task is the lowest
  number not yet done.
- Subagent rows: added when a subagent starts, removed when that subagent's own turn ends.
  Background subagents keep their row until they finish.
- There is no "blocked" count. Spine records no blocked state.

### Agent monitor

The agent rows and the grouped line in the card, described above. They read only what the engine
already reports (`agent.spawn`, the agent's own `tool.call`s and `turn.complete`). Hide them with
`monitor: off` in `.spine/display.md`; `progress: off` does not hide agent rows. Tool counts cover tool
calls the engine attributes to that agent.

### Alerts

Toasts for three thresholds, each in minutes or percent, set in `.spine/display.md`:

| Line | Default | Toast |
|---|---|---|
| `alert-memory: 70` | 70 | `memory 71% · /compact soon`, once when the fill reaches it; it re-arms after the fill drops 5 points below |
| `alert-agent: 15` | 15 min | `implementer has been running 16m`, once per agent |
| `alert-reply: 10` | 10 min | `no reply for 11m while 2 agents work`, once until the next reply |

`off` silences one (`alert-agent: off`); `alerts: off` silences all. `monitor: off` also silences the agent and
reply alerts, `economy: off` the memory one. At most 3 toasts per check.

They add no timer: they are checked on events that already run (a context measurement, a finished turn, and the
one 5 s redraw that exists while an agent row is showing). So the reply alert can only fire while an agent is
running, which is the case it exists for. A permanent "time since last reply" readout is not drawn: the NOW line
already shows how long the task has run, and a gap only matters when it is long, which is what the toast says.

### Token economy

- **Memory**: the gauge on line 1 is the engine's own context-fill figure (`session.measure`); before the
  engine has one, the last turn's input tokens over the window. At 70% or more it turns amber and adds
  `— /compact soon`. Spine never compacts for you. There is no cache countdown.
- **Effort drop**: only for a *simple* prompt: 120 characters or less and starting with `rename`,
  `move`, `delete`, `what is` or `show`. The main loop's steps for that turn run one effort level
  lower, never below `low`, never up. Left alone: short replies (`ok`, `yes`), slash commands,
  prompts mentioning design, debugging or review words, long prompts, subagents, and a numeric
  effort budget. Word lists and the threshold are in `hooks/display/effort-rules.ts`. A decision
  and each change is written to the debug log (`claude --debug`, lines `spine economy: ...`; the
  prompt text is never logged). Turn it off with `effort: keep` in `.spine/display.md`; hide the
  memory gauge with `economy: off`.
- Not built: no Haiku compaction, no usage-limit warnings.

**Known limits**
- The ledger has no plan identifier. A task number left over from an earlier plan can count as
  done in the current one.
- The band refreshes on events (prompt submit, turn end, a finished Write/Edit/Bash), not by
  polling. The controller writes the ledger during its turn, so the band can be one step
  behind until the next event.
- The only timer is one 5 s redraw, alive only while a subagent row is showing.
- Plan and ledger are read relative to the folder Claude started in.

**Turning it off:** create `.spine/display.md` and add `progress: off`. (Not `.spine/config.md`,
which the Assert Gate hashes.) There is no slash command to show or hide it.

**Where it runs**
- Mods draw in the CLI and the desktop app, not in `claude -p`. They load only in trusted
  folders. A mod runs with your permissions.
- The bar uses block characters (`█ ░`) on every surface. For a console that cannot draw them, set
  `bar: ascii` in `.spine/display.md` (`# - >`). Values: `auto | blocks | ascii`; `auto` is blocks.
  A mod cannot detect the terminal: `$.env.get("WT_SESSION")` returns `undefined` even in Windows
  Terminal, so there is no automatic fallback.
- Colours are fixed hex values (the Clay palette in `hooks/display/palette.ts`, no gradient), tuned for a dark
  terminal. The mod API cannot tell a light theme from a dark one, so there is no light variant. Every state
  also has a glyph or text marker, and pills use a text background colour (`backgroundColor`), which 2.1.302
  supports.
- The pill tick is `🗸` (U+1F5F8), a thin single-width text tick. `✓` (U+2713) drew as a square-root sign in
  Cascadia and `✔` (U+2714) as a double-width colour emoji. A mod cannot test what a font draws, so if yours
  shows `🗸` badly, put `tick: ✓` (any one or two characters, e.g. `tick: v`) in `.spine/display.md`.
- **Versions that passed.** Lowest: **Claude Code 2.1.302** (terminal CLI), checked by eye in CMD, PowerShell
  and Windows Terminal. Also **2.1.334** (desktop app), checked by eye. On both, the mod loads next to Spine's
  gates and start-up hook, and `claude plugin test` and `claude plugin validate` pass. **Not tested:** anything
  older than 2.1.302, and what an older install does with the `modules` entry (a version that has no mod loader
  would most likely ignore it, but that is a guess); macOS and Linux; a light terminal theme (the colours are
  fixed for dark); the VS Code and JetBrains extensions; the web app; a remote workspace; drawing under
  `claude -p` (mods do not draw there, so only the hooks were exercised).

**Cost, measured** on one Windows machine (Claude Code 2.1.302, `claude -p` stream-json with the Haiku model, 3
alternating runs each, Spine off vs on; every other plugin was loaded in both). One process tree, sampled twice a
second:

| | Spine off | Spine on |
|---|---|---|
| Idle CPU (20 s, waiting for input), % of one core | 2.2 – 2.9 (mean 2.5) | 1.8 – 3.3 (mean 2.7) |
| Idle memory, peak | 772 – 785 MB | 773 – 778 MB |
| Busy turn (8 tool calls, about 20 s): CPU seconds | 1.9 – 3.0 (mean 2.3) | 1.8 – 3.5 (mean 2.5) |
| Busy turn: peak memory | 840 – 859 MB (mean 849) | 848 – 916 MB (mean 875) |

The CPU difference is inside the run-to-run spread. Peak memory during a busy turn was about 25 MB higher with
Spine on, and the ranges overlap. These runs draw nothing, so the cost of painting the band is not in them.

## Secret box

A fallback, not a masked input box: Claude never sees a `.env` value, and Spine blocks the ways one could leak.
Claude calls the `request_secret` tool with a variable **name** and a reason; you put the value in `.env`
yourself; Claude gets the placeholder `[secret:NAME]` and writes code that reads the variable. The usage
rules are in that tool's description (no skill). It runs inside the display module (`hooks.json` allows one
module per plugin) but is independent of `.spine/display.md`: turning every display section off does not
switch it off, and it has no off switch.

- **Redacts tool output and your prompts.** Every value in `.env` and `.env.*` (not `.example`,
  `.sample`, `.template`) of 6+ characters becomes `[secret:NAME]`. Well-known token shapes are
  hidden even when not in `.env`: Anthropic and OpenAI-style `sk-` keys, GitHub tokens, AWS key ids,
  Slack tokens, Google API keys, JWTs, private-key blocks, `Bearer` tokens, and the value in any
  `...KEY/TOKEN/SECRET/PASSWORD = value` line. Mod API 2.1.302 has no `$.session.redact`, so
  these are Spine's own patterns.
- **Blocks:** Read, Write and Edit of a `.env` file (Windows `\` and `/` paths alike); `git add` naming a `.env`
  file; `git add .`/`-A`/`-u`/`*` and `git commit -a` when `git ls-files --others --modified --exclude-standard`
  says a `.env` file anywhere in the repo would be staged (one process, only for those commands); a `git commit`
  with a `.env` file staged; `git add` hidden in `$(...)`, backticks, `eval` or `sh -c`. If git cannot list the
  files, the command is blocked.
- **Fails closed.** A check that errors withholds the tool result, drops the prompt, or blocks the
  call. Oversized output is cut and a too-deeply nested result is withheld, never passed unscanned. A bug in the
  display code never denies a call or drops a prompt: only the secret box can.

**Scanner speed, measured** in the Claude Code runtime on this machine, one string of 1 MB (longer is cut at
1 MB): typical log text 8 – 25 ms; 10 MB of text (cut to 1 MB) 28 ms; a token shape on every line 47 ms; the worst
hostile input tried (`KEY` repeated 350,000 times) 120 ms. A result made of 20,000 short strings with 100 known
values takes about 0.5 s. A repeated keyword used to make the scan quadratic (minutes for that input); the
name after a keyword is now capped at 40 characters and a test pins it.

**Known limits.** It cannot see a secret it has no value or shape for (a short or oddly formatted
password not in `.env`). Only the `.env` files in the folder Claude started in are read for values;
one in a subfolder is blocked by name and by the git checks, but its values are not known to the redactor.
It does not stop Bash from writing a `.env` (`echo X=1 > .env`) or reading it
under another name. Redaction covers tool results and prompts, not file content already in the
transcript before the mod loaded, and a value the user types after a Claude question is a prompt:
it is redacted before the model reads it, but it is still typed into the terminal. Rotate any secret
that was pasted.

## Philosophy

- **AI drafts, humans decide** — and the human must be capable of verifying, not just
  nominally accountable.
- **A gate that depends on willpower is not a gate.** Enforce in tooling, or assume it
  gets skipped under deadline.
- **Code is the source of truth.** Specs gate the build; they don't replace what runs.
- **Smaller and more often beats bigger and later.**
- **Isolation is blind above the task.** Pin cross-cutting context before task one —
  a subagent fed only its brief cannot see it's pointed at the wrong place.

## Provenance

Spine is built by merging Superpowers (the context-isolation engine) with mattpocock/skills
(the FRAME alignment stage) and the *ideas* of ECC, gstack, and agent-skills — those three
contribute no copied files, only concepts reimplemented as Spine's own tooling. Full
design rationale: `The Spine — End-to-End Engineering Process.md`.

## Status

Phase 1 (walking skeleton) and Phase 2 (enforcement) closed, live-confirmed across 9 test
rounds. Phase 3 (grafts — confidence-tagged grilling, capability tracking, browser QA)
complete. First full PLAN→BUILD→REVIEW→FINISH cycle completed and independently verified.
Full version history, every bug found and fixed, and what's still unproven: see
`PHASE1-3-ACCEPTANCE.md`.

## License

MIT. Internal bOnline tooling.
