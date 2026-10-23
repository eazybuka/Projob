# Skill Summary — EazyBuka (`.claude/skills`)

A plain-language guide to the nine skills installed in this project, what each one does,
and how we use them while building **EazyBuka**.

> The skills live under `.claude/skills/` as symlinks into `.agents/skills/`. They are **one
> connected workflow system**, not nine standalone tools. Each skill owns one job and hands off
> to the next.

---

## The big picture — a pipeline

They form a pipeline that goes from *idea → decision → code → proof → docs*, plus two you run
on demand (`debug`, `document`).

```
/scope      →  WHAT to build & in what order        (docs/scope/)
/architect  →  HOW to build it, the decision        (docs/specs/)
/audit      →  bootstrap AI context files           (AGENTS.md)
/develop    →  build the code from the spec
/test       →  write the test suite for that code
/check      →  prove it works + fresh-model review  (docs/reviews/)
/debug      →  fix a specific bug (root-cause loop)  [on demand]
/document   →  write PR / changelog / postmortem     [on demand]
/sync       →  update the docs after it ships
```

**The golden rule they all follow:** load-bearing decisions happen in `/architect`, not
mid-build. `/develop` will stop and send you back to `/architect` if it hits an undecided
choice (like "which payment provider" or "which calling SDK").

---

## Each skill in plain terms

### `/scope` — the planner
Turns a product idea into an ordered, coarse list of features grouped into phases, tracking the
status of each (not started / in progress / done). Answers *"what do I build next and what needs
a decision first?"* — **not** how to build it. Lives in `docs/scope/`. This is essentially the
machine-readable version of our `context/build-plan.md`.

### `/architect` — the decision-maker
When choosing between approaches (e.g. Firestore chat vs a third-party SDK, ZEGOCLOUD vs Agora),
it asks deep questions, recommends an answer, and writes a **build spec** to `docs/specs/`. Owns
all spec files. This is exactly the work we did by hand for the messaging/calling decision.

### `/audit` — the context bootstrapper
Scans the codebase and writes `AGENTS.md` files (a root one plus per-area ones) that every other
skill and AI tool reads for project conventions. Only adds what is missing; never overwrites your
curated notes. The "teach the AI about this repo" step.

### `/develop` — the builder
Reads a spec + the `AGENTS.md` conventions and writes the actual code. Works in tracks: **UI**
(components/pages), **Logical** (APIs/services/data/integrations), or both. Step 0 checks that a
spec exists for anything load-bearing; if not, it routes you to `/architect` first.

### `/test` — the test writer
Targets the code you just changed (uncommitted), classifies each file (pure logic, component, API
route, page/flow), and writes the right kind of test for each. Writes tests, never app code.

### `/check` — the pre-merge gate (two modes)
- **`verify`** — actually **runs the app** and confirms the feature behaves per the spec
  (something green tests can miss).
- **`review`** — a senior code review of your diff, deliberately run on a **different model** than
  wrote the code, so it does not share the author's blind spots. Writes findings to `docs/reviews/`.

Neither mode edits your code — `verify` points you at `/debug`, `review` hands you a findings list.

### `/debug` — the bug investigator
Runs a strict *reproduce → localize → hypothesize → test → fix → verify* loop, one hypothesis at a
time, and applies the **smallest** fix for the root cause (no sneaking in refactors). Use it when
a bug is not obvious.

### `/document` — the technical writer
Generates a **PR description, changelog entry, release note, or postmortem** from the real git
history — never invented. Good for when you open a PR or ship a release.

### `/sync` — the closer
After a change ships, it updates the `AGENTS.md` files, the scope statuses, and spec status lines
to match what the repo now shows. Surgical edits only; it will not rewrite your prose.

---

## How this maps to EazyBuka right now

Two important realities:

1. **None of these are bootstrapped yet.** The project has no `AGENTS.md`, no `docs/` folder, and
   no `CLAUDE.md`. Our project docs currently live in `context/` (architecture, build-plan, etc.).
   The skills expect `docs/specs/`, `docs/scope/`, and `AGENTS.md`. So the skill system and the
   `context/` docs are **two parallel documentation setups** right now. They do not conflict, but
   running the skills "for real" assumes the `AGENTS.md` / `docs/` layout exists.

2. **We have already been doing this workflow manually.** What we did for the messaging/calling
   decision (ask questions → recommend ZEGOCLOUD + Firestore → write it into the docs) is literally
   the `/architect` job. `context/build-plan.md` is a hand-made `/scope`.

### Which skill for which EazyBuka task

| Your situation | Skill to use |
| --- | --- |
| Formalize the **Phase 6 messaging/calling** plan into a real spec with acceptance criteria | `/architect` |
| Build the Firestore chat / ZEGOCLOUD code from that spec | `/develop` |
| Write tests for the chat hook + token function | `/test` |
| Prove the chat/calling actually works before merge | `/check verify` |
| Get a fresh-model review before a PR | `/check review` |
| Fix the known gaps (the `payment_status` bug, the route typo) | `/debug` |
| Bootstrap `AGENTS.md` so all skills know your conventions | `/audit` |

---

## One decision to make

Because the skills use `docs/` + `AGENTS.md` and we already have a rich `context/` folder, decide
whether to (a) let `/audit` generate `AGENTS.md` pointers alongside `context/`, or (b) keep the two
in sync manually.

**Suggested starting point:** run `/audit` first so every later skill has your conventions to read,
then `/architect` to turn the Phase 6 messaging/calling plan into a proper spec.
