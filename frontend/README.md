# PunchList frontend

The `frontend-updates` branch adds a persistent home/project sidebar, tablet icon rail, and accessible mobile navigation drawer. The dashboard includes linked summary cards, recent projects, assignments, the existing work-trends chart, and recent activity sourced from project notifications. `/projects`, `/my-items`, and `/notifications` provide working list views. Project overview uses existing summary data; drawings, members, reports, project settings, and project-wide item management remain explicit placeholders. Reports and project settings require the current project's admin role in navigation and route rendering.

Recent projects use per-user visit history in sessionStorage, falling back to `updated_at` before projects have been visited. Membership still comes from the API. Optional project descriptions are supported, with demo descriptions kept in the mock fixtures. Pending-review tracking is unavailable in the existing three-status API, so its card and destination explicitly report that limit. No additional API endpoints are required. Existing verification results below predate this sidebar update.

Implements the sign-in flow, project dashboard, shared shell, and placeholder routes from [the build spec](../README%20copy.md). Appendix source files and date tests are copied verbatim and excluded from automatic formatting.

## Run

```powershell
npm install
npm run dev
```

Sign in as `dana.whitfield@umbc.test` with password `Retrievers2026`. Marcus's account is listed in the root README and the build spec. Mock accounts are illustrative data, not real credentials.

`.env.development` enables MSW and sets `VITE_API_BASE_URL=/api`. The application keeps access tokens in memory. Only the mock layer simulates its refresh cookie using sessionStorage; the assigned-items filter also uses sessionStorage as required by the spec.

## Backend integration

Set `VITE_USE_MOCKS=false` when using the real API. Vite proxies `/api` to `http://localhost:8000`; set `VITE_API_BASE_URL` for another deployment. Production builds disable mocks by default. To preview a standalone mock production build in PowerShell:

```powershell
$env:VITE_USE_MOCKS = 'true'
npm run build
npm run preview
```

The API must implement the contract in Section 11 of the spec, including:

- `GET /me` with `can_create_projects` and cross-project `GET /me/punch-items`.
- `GET /me/work-trends?days=14` for the added-vs-pending dashboard graph, described below.
- Project membership, roles, and summary counts on `GET /projects`.
- Login, refresh, logout, invitation acceptance, and password-reset request/confirmation.
- Notifications, individual read updates, and read-all.
- Refresh cookies set by the server as httpOnly, Secure, SameSite=Strict; access lifetime 900 seconds and refresh lifetime seven days.

If FastAPI accepts OAuth2 form fields instead of JSON login, adapt only `src/features/auth/api.ts`. Password-reset emails, invitation delivery, and authorization enforcement belong to the backend. Mock reset token `valid-reset` changes Dana's password; `valid-invite` signs in Marcus with the chosen password. Expired tokens are `expired-reset` and `expired-invite`.

### Work history graph

The dashboard shows 14 calendar days including today. **Added** is the number of items added to the signed-in user's assigned work that day. **Pending** is the number of that user's unfinished items at the end of that day; today's point is the current count. Completed work reduces pending, but does not erase its earlier additions. Due-today and overdue counts come from current assignments, independently of the chart.

The authenticated history endpoint returns chronological, unique ISO dates with nonnegative integer counts:

```json
{
  "points": [
    { "date": "2026-10-08", "added": 2, "pending": 4 },
    { "date": "2026-10-09", "added": 1, "pending": 5 }
  ]
}
```

Return all 14 dates, including zero-addition days, using the same reporting timezone as due dates. Derive historical pending counts from lifecycle/assignment events, not from today's item snapshot; account for completions, reopens, assignment changes, and removals as appropriate. The frontend validates the response and refreshes it every 30 seconds. Development uses explicit demo lifecycle events in `src/mocks/workTrends.ts`, not real historical records. `?mockFail=trends` exercises its retry state.

The graph uses responsive SVG without an extra chart dependency. Solid black circles represent Added; dashed gray squares represent Pending. Mouse, touch, arrow keys, Home/End, and labeled previous/next buttons inspect daily values.

## Verification

```powershell
npm run build
npm run test:run
npm run lint
npm run format
```

Browser QA uses development-only tools outside the app's dependencies. With the dev server running, install and run them in a temporary folder:

```powershell
$qaDir = Join-Path $env:TEMP 'punchlist-browser-qa'
$env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'
npm install --prefix $qaDir --no-audit --no-fund @playwright/test @axe-core/playwright lighthouse puppeteer-core
& (Join-Path $qaDir 'node_modules/.bin/playwright.cmd') install chromium
$env:PUNCHLIST_QA_DIR = $qaDir
node scripts/verify-browser.mjs
```

Screenshots and the browser audit report are written to `verification/`. The complete results and any differences from the literal specification are recorded in [VERIFICATION.md](VERIFICATION.md). MSW integration follows its [browser setup](https://mswjs.io/api/setup-worker/) and [Node test setup](https://mswjs.io/api/setup-server/); Tailwind uses the documented [Vite integration](https://tailwindcss.com/docs/installation/using-vite).
