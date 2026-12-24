# Junie Code Review — VODless
Date: 2026-12-24 (KST)
Reviewer: Junie CLI 26.12.2 (build 4327.12) — JetBrains AI coding agent — via Google Gemini (BYOK).

## Scope
- Documentation: `README.md`, `DESIGN.md`, `docs/METHODOLOGY.md`
- Frontend: `index.html`, `app/index.html`, `app/styles.css`, `app/js/main.js`, `app/js/analytics.js`, `app/js/insights.js`, `app/js/brief.js`, `app/js/charts.js`, `app/js/grid-adapter.js`
- Scripts: `scripts/export_grid_feed.py`, `scripts/generate_demo_data.py`
- Infrastructure: `package.json`, `tests/run_app_check.py`, `tests/last_run.json`

## Summary
| ID | Severity | Category | Location | Finding |
|---|---|---|---|---|
| J-01 | Medium | Accessibility | app/js/charts.js:70 | Clickable SVG hotspot lacks keyboard accessibility attributes. |
| J-02 | Medium | Accessibility | app/js/main.js:346 | Form labels lack `for`/`id` association with select elements. |
| J-03 | Low | Accessibility | app/js/main.js:160 | Navigation buttons toggle active class without `aria-current`. |
| J-04 | Medium | Security | app/js/main.js:851 | Tooltip assignment uses `innerHTML` with partial escaping. |
| J-05 | Medium | Performance | app/js/main.js:175-179 | Full view replacement via `innerHTML` on every tab switch. |
| J-06 | Medium | Correctness | scripts/export_grid_feed.py:92-93 | `parse_dt` silently catches exceptions and returns `None`. |

## Findings

### J-01: Clickable SVG Hotspot Lacks Accessibility
- **Severity**: Medium
- **Category**: Accessibility
- **Location**: `app/js/charts.js:70`
- **Evidence**: 
  ```js
  parts.push(`<g class="hotspot" data-hotspot="${esc(h.key)}" data-tip="${esc(h.tip || h.callout || '')}" style="cursor:pointer">`);
  ```
- **Why it matters**: The hotspot group element is interactive (clicked via event handler) but has no `tabindex`, `role="button"`, or keyboard event handlers, making it inaccessible to screen reader and keyboard-only users.
- **Suggested Fix**: Add `role="button"`, `tabindex="0"`, and keydown event listeners.

### J-02: Form Controls Lack Label Association
- **Severity**: Medium
- **Category**: Accessibility
- **Location**: `app/js/main.js:346` (and 348, 482)
- **Evidence**: 
  ```js
  <div class="ctl"><label>Ability</label><select data-bind="utility.ability">${abilityOptions}</select></div>
  ```
- **Why it matters**: Dynamic filter labels are standalone text elements rather than explicitly associated with their corresponding `<select>` elements via `for` and `id`.
- **Suggested Fix**: Associate labels with select inputs using unique IDs and `for` attributes.

### J-03: Navigation State Lacks ARIA Indicator
- **Severity**: Low
- **Category**: Accessibility
- **Location**: `app/js/main.js:160`
- **Evidence**: 
  ```js
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  ```
- **Why it matters**: Active navigation tabs are indicated solely by the CSS `active` class without assistive technology attributes like `aria-current`.
- **Suggested Fix**: Set `aria-current="page"` on the active navigation button.

### J-04: Tooltip HTML Injection Risk
- **Severity**: Medium
- **Category**: Security
- **Location**: `app/js/main.js:851`
- **Evidence**: 
  ```js
  tip.innerHTML = el.dataset.tip.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  ```
- **Why it matters**: Assigning tooltips via `innerHTML` after partial replacement of `&` and `<` is fragile and can lead to injection issues if other special characters or attributes are improperly handled.
- **Suggested Fix**: Use `textContent` instead of `innerHTML`.
- **Status**: Fixed on 2026-12-24 (KST) with Junie CLI — `innerHTML` replaced by `textContent`.

### J-05: Full View Re-rendering on Tab Switch
- **Severity**: Medium
- **Category**: Performance
- **Location**: `app/js/main.js:175-179`
- **Evidence**: 
  ```js
  if (state.tab === 'overview') view.innerHTML = renderOverview();
  else if (state.tab === 'utility') view.innerHTML = renderUtility();
  else if (state.tab === 'operator') view.innerHTML = renderOperator();
  else if (state.tab === 'flow') view.innerHTML = renderFlow();
  else view.innerHTML = renderBrief();
  ```
- **Why it matters**: Clearing and rewriting the entire view container's `innerHTML` on every tab navigation triggers full DOM reconstruction and relayouts.
- **Suggested Fix**: Cache rendered views or update DOM elements incrementally.

### J-06: Silent Exception Swallowing in Date Parsing
- **Severity**: Medium
- **Category**: Correctness
- **Location**: `scripts/export_grid_feed.py:92-93`
- **Evidence**: 
  ```python
  except Exception:
      return None
  ```
- **Why it matters**: Catching all exceptions silently during date parsing masks data feed malformations and makes troubleshooting difficult.
- **Suggested Fix**: Log parsing failures or restrict caught exceptions to specific parsing errors.

## What is solid
- Zero dependencies architecture is consistently implemented across all ES modules.
- Robust verification suite (`tests/run_app_check.py`).
- Clean separation of pure logic in `analytics.js` and `insights.js`.

## Docs vs code mismatches
- None verified.

## Verification log
Command executed:
```bash
sed -n '70p;76p' app/js/charts.js; sed -n '160p;175,179p;346,348p;482p;851p' app/js/main.js; sed -n '88,93p' scripts/export_grid_feed.py
```

Output lines printed:
```
      parts.push(`<g class="hotspot" data-hotspot="${esc(h.key)}" data-tip="${esc(h.tip || h.callout || '')}" style="cursor:pointer">`);
  return `<svg viewBox="50 0 900 1000" class="map-svg" role="img" aria-label="Tactical map with placements">${parts.join('')}</svg>`;
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  if (state.tab === 'overview') view.innerHTML = renderOverview();
  else if (state.tab === 'utility') view.innerHTML = renderUtility();
  else if (state.tab === 'operator') view.innerHTML = renderOperator();
  else if (state.tab === 'flow') view.innerHTML = renderFlow();
  else view.innerHTML = renderBrief();
    <div class="ctl"><label>Ability</label><select data-bind="utility.ability">${abilityOptions}</select></div>
    <div class="ctl"><label>Agent</label><select data-bind="utility.agent">${agentOptions}</select></div>
    <div class="ctl"><label>Phase</label><select data-bind="utility.phase">${phaseOptions}</select></div>
    <div class="ctl"><label>Holder</label><select data-bind="operator.holder">${holderOptions}</select></div>
    tip.innerHTML = el.dataset.tip.replace(/&/g, '&amp;').replace(/</g, '&lt;');

def parse_dt(s: str):
    try:
        return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None
```
