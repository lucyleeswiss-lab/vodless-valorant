# JetBrains Tooling Notes — Junie CLI on VODless

Date: 2026-12-24 (KST)
Project: **VODless** — Cloud9 × JetBrains "Sky's The Limit 2026" hackathon, Category 1 (VAL/GC)
Repository: <https://github.com/lucyleeswiss-lab/vodless-valorant> · Live app: <https://lucyleeswiss-lab.github.io/vodless-valorant/>

This document records exactly how a JetBrains tool was used to build on this project: **JetBrains Junie CLI**, the JetBrains AI coding agent. Everything below is what actually happened in this session; nothing is added for presentation.

## Tool used

| Item | Value |
|---|---|
| Tool | **JetBrains Junie CLI** (AI coding agent) — the JetBrains tool used for this submission |
| Version | **26.12.2 (build 4327.12)**, linux-amd64 |
| Installed | 2026-12-24, ~11:06–11:08 KST |
| Install command | `curl -fsSL https://junie.jetbrains.com/install.sh \| bash` (official installer) |
| Binary | `/workspace/.local/bin/junie` |
| Docs followed | [Quickstart](https://junie.jetbrains.com/docs/junie-cli.html) · [BYOK](https://junie.jetbrains.com/docs/byok.html) · [Headless mode](https://junie.jetbrains.com/docs/junie-headless.html) · [Environment variables](https://junie.jetbrains.com/docs/environment-variables.html) · [CLI reference](https://junie.jetbrains.com/docs/parameters.html) · [Guidelines](https://junie.jetbrains.com/docs/guidelines-and-memory.html) |

Not used: JetBrains IDE, JetBrains Air, a JetBrains account sign-in, or any paid JetBrains subscription.

### Environment notes (for reproducibility)

The Linux sandbox had no `unzip` and only a 128 MB `/tmp`. To let the official installer finish, a minimal `unzip` shim (Python `zipfile`) was placed in `~/.local/bin` and `TMPDIR` was pointed at the workspace. Nothing in Junie itself was modified.

## Authentication — BYOK (Bring Your Own Key), Google Gemini

- Junie CLI was authenticated through **BYOK** with the **Google** provider (`--provider google`), using the user's free Google Gemini API key supplied from the vault as the `JUNIE_GOOGLE_API_KEY` environment variable (the key value is never written to this repository or to any log we produced).
- No JetBrains account, no Junie API key, no paid subscription and **no card or payment of any kind** were used. The free-tier Google key is billed by Google at $0 for free-tier usage.
- First successful headless call (11:08 KST): Junie printed `Authenticated successfully` and returned the requested token.
- Models used (all Google Gemini via the same BYOK key):
  - `gemini-3-flash-preview` — first full-repository review pass; the free-tier daily request limit for this model (20 requests/day) was reached while reading the repository, so the run was completed on the other models below.
  - `gemini-3.1-flash-lite` — completed the first draft of the review.
  - `gemini-3.5-flash-lite` — verification/correction passes, the safe fix, and the final document updates.
  - `gemini-3.8-flash` (provider reported high demand), `gemini-3.1-pro-preview` (free quota unavailable) and `gemini-3.7-flash` (answered a one-word probe only after ~3 minutes) were probed but not used for the work.

## Runs (all times KST, 2026-12-24)

| Time | Model | What was asked (prompt summary) | Outcome |
|---|---|---|---|
| 11:08 | gemini-3.1-flash-lite | Smoke test — "Reply with exactly: JUNIE_BYOK_OK" | `Authenticated successfully`; OK (12 s) |
| 11:17–11:22 | gemini-3-flash-preview | **Full code review prompt** (`--task`, non-interactive): read `README.md`, `DESIGN.md`, `docs/METHODOLOGY.md`, `app/index.html`, `app/styles.css`, every `app/js/*.js` module, `scripts/*.py`, `tests/*`, `package.json`; look for bugs, accessibility, performance, security and docs-vs-code issues; write `docs/JUNIE_REVIEW.md` (summary table + findings with file:line evidence) and `.junie/guidelines.md`; do not change app code. | Read the repository (see Scope in `docs/JUNIE_REVIEW.md`); reached the free-tier request limit for `gemini-3-flash-preview`; stopped at the shell's 295 s limit |
| 11:22–11:23 | gemini-3.1-flash-lite | Resume the same session (`--session-id`): finish the review from the files already read, write `docs/JUNIE_REVIEW.md` and `.junie/guidelines.md`. | First draft of both files written (23 s) |
| 11:25–11:26 | gemini-3.1-flash-lite | **Correction pass** — "your draft contains claims not present in the repository (e.g. a d3.js reference); rewrite using only exact quoted code and line numbers; verify with grep/sed." | Rewritten with 6 findings, but still contained unverified claims |
| 11:28 | gemini-3.5-flash-lite | **Second correction pass** — run `sed -n` for the exact candidate lines (charts.js:70/76; main.js:160,175–179,346–348,482,851; export_grid_feed.py:88–93), use only lines that were printed verbatim, add a `## Verification log` section. | Final `docs/JUNIE_REVIEW.md`: 6 verified findings (J-01…J-06) + verification log (21 s) |
| 11:28–11:29 | gemini-3.5-flash-lite | **Apply one safe fix** — finding J-04: replace `tip.innerHTML = el.dataset.tip.replace(...)` with `tip.textContent = el.dataset.tip;` at `app/js/main.js:851`; mark the finding as fixed. | 1-line change applied; finding marked "Status: Fixed" (51 s) |
| 11:30 | gemini-3.5-flash-lite | Update the review header (Reviewer line) and the Scope list to the files actually reviewed. | `docs/JUNIE_REVIEW.md` header/scope updated (20 s) |

Example invocation (headless, non-interactive; key from environment):

```bash
JUNIE_LLM_PROVIDER=google JUNIE_GOOGLE_API_KEY="$GEMINI_API_KEY" \
  junie --provider google --model gemini-3.5-flash-lite \
        --trust-project --skip-update-check --share-anonymous-statistics=false \
        --session-id session-261224-111719-1g81 \
        --task "…"
```

## What Junie produced

1. **`docs/JUNIE_REVIEW.md`** — repository-wide code review with a prioritized summary table and six findings, each with exact `file:line` evidence quoted from the code, plus a `## Verification log` showing the command output the findings were checked against:
   - **J-01 (Medium, Accessibility)** `app/js/charts.js:70` — clickable SVG hotspot `<g class="hotspot" data-hotspot=… style="cursor:pointer">` has no `tabindex`, `role="button"` or keyboard handler; the parent `<svg role="img">` (line 76) hides it from assistive tech.
   - **J-02 (Medium, Accessibility)** `app/js/main.js:346` (also 348, 482) — dynamically rendered filter `<label>Ability</label><select data-bind="utility.ability">` labels are not associated with their `<select>` via `for`/`id` (unlike `app/index.html:29`).
   - **J-03 (Low, Accessibility)** `app/js/main.js:160` — nav buttons only toggle the `active` class; no `aria-current`.
   - **J-04 (Medium, Security)** `app/js/main.js:851` — tooltip was assigned with `innerHTML` after partial escaping of `&` and `<`. **Fixed (see below).**
   - **J-05 (Medium, Performance)** `app/js/main.js:175–179` — the entire view is replaced with `innerHTML` on every tab switch.
   - **J-06 (Medium, Correctness)** `scripts/export_grid_feed.py:92–93` — `parse_dt` catches `Exception` and silently returns `None`.

   Honesty note: the first draft (by the smaller flash-lite model) contained generic claims that could not be found in the code (e.g. a `d3.js` mention in `README.md`). Those were rejected in two correction passes, after which Junie rewrote the review using only lines printed verbatim by a `sed -n` command — recorded in the document's `## Verification log`.

2. **`.junie/guidelines.md`** — concise project guidelines for future Junie sessions (stack: vanilla ES modules, zero dependencies, no build step; run: `python3 -m http.server 8080`, open `/app/`; test: `python3 tests/run_app_check.py`, 33 checks with Playwright Chromium; architecture: pure functions in `analytics.js`/`insights.js`, thresholds in `insights.js`, GRID licensed data never committed, demo data synthetic, landing points inferred from cast position + aim vector × nominal range; style: no frameworks/build tools).

3. **One safe fix applied by Junie** — finding **J-04**, `app/js/main.js:851`:

   ```diff
   -    tip.innerHTML = el.dataset.tip.replace(/&/g, '&amp;').replace(/</g, '&lt;');
   +    tip.textContent = el.dataset.tip;
   ```

   Tooltip text renders identically (data-tip values contain no HTML), but the `innerHTML` sink is gone. No other app behaviour or layout was changed.

## Verification

- `python3 tests/run_app_check.py` (headless Chromium, Playwright) **before** the change: **33/33 checks passed** (baseline re-run at 11:11 KST).
- Same suite **after** the Junie fix: **33/33 checks passed**, 0 page errors, 0 console errors.

## Commits

- `9fbd7d5bb853976b908ba17e0622b7f9ce9e81f7` — *Apply Junie review finding J-04 (tooltip via textContent) with Junie review and guidelines* (`app/js/main.js`, `docs/JUNIE_REVIEW.md`, `.junie/guidelines.md`)
- The commit that adds this file — *Add Junie (JetBrains AI coding agent) review and tooling notes* (see `git log -- docs/JETBRAINS_TOOLING.md`)

Pushed to `origin/main` of <https://github.com/lucyleeswiss-lab/vodless-valorant>.

## Tooling explanation (short version for the Devpost submission)

> We used JetBrains Junie CLI (v26.12.2), JetBrains' AI coding agent, connected by BYOK to a Google Gemini model. Running headless in the repository, Junie reviewed the VODless codebase across `app/js/*`, `scripts/` and the docs, wrote the prioritized findings in `docs/JUNIE_REVIEW.md` (with quoted `file:line` evidence and a verification log) and the project guidelines in `.junie/guidelines.md`, and applied one safe fix (J-04: the map tooltip now uses `textContent` instead of `innerHTML` in `app/js/main.js`), after which the 33-check Playwright suite still passed 33/33.
