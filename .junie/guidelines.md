# VODless Development Guidelines

### Stack
- **Languages**: Vanilla JavaScript (ES Modules), Python 3 (scripts & tests).
- **Dependencies**: Zero. No external libraries, frameworks, or build steps.
- **Environment**: Static web server.

### Running the App
- Command: `python3 -m http.server 8080`
- Access: Navigate to `/app/` in your browser.

### Running Tests
- Command: `python3 tests/run_app_check.py`
- Requirements: Requires Playwright Chromium installed in the environment (33 checks).

### Architecture
- **JS Modules**: `analytics.js` and `insights.js` contain pure functions.
- **Config**: Thresholds and constants are centralized in `insights.js`.
- **Data Handling**:
  - GRID licensed data must never be committed.
  - Demo data is strictly synthetic.
  - Landing points are inferred based on cast position + aim vector × nominal range.

### Style Rules
- Keep everything static and lightweight.
- Follow existing vanilla JS patterns.
- Do not introduce build tools (e.g., Webpack, Vite).
- Keep JSDoc/comments consistent with the existing codebase style.
