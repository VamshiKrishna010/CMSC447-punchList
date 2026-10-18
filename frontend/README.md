# PunchList frontend

## Project permissions

The shared UI reads project roles only from the authenticated `GET /projects` response (`my_role`). `src/lib/permissions.ts` contains the central role configuration and contextual item checks. `useProjectAccess`, `ProjectPermission`, `ProjectActions`, and `ItemActions` provide reusable access boundaries and controls. Roles can differ per project; being an Admin on one project never grants access to another project. There is no role selector and browser storage is never an authorization source.

Admins and Power Collaborators see project-wide items and members; only Admins see project settings and permission management or close controls. Collaborators see their own assignments. Optional `access.can_view_drawings` and `access.can_read_reports` grants on the existing project response allow collaborator drawings and Power Collaborator report reads respectively; missing grants deny those conditional links and routes. Project summaries/counts and thumbnails must already be scoped by the backend to the caller's permitted information. Demo fixtures restrict collaborator counts to assigned work and omit unauthorized drawing thumbnails.

Assignments and notifications are filtered before being cached/rendered against current memberships. The existing `/me/punch-items` endpoint represents the current user's assignments; legacy responses may omit `assignee_id`, which is normalized only at this endpoint. Explicit other assignees and items from nonmember projects are excluded. Without an item-level read endpoint or explicit item read grants, collaborator item access conservatively requires a known own assignment. User query caches are separated by authenticated user, and permission failures do not render stale project controls. Work history remains a server-scoped aggregate from the existing endpoint; the server must restrict it to the user's authorized history.

Future write controls are disabled and labeled as unavailable; no create, assign, edit, review, or close requests have been invented. The existing three-status API has no ready-for-review state. Backend authorization must independently enforce all protected reads and writes, item ownership, and grants; these frontend checks are only for the user interface.

For development UI testing, sign in with `Retrievers2026` using Dana (Admin on P1, Power Collaborator on P2, Collaborator on P3/P4), Marcus (Collaborator on P1/P2, drawing access only on P1), or `priya.shah@umbc.test` (Power Collaborator on P1/P2, report-read access only on P2). Priya and all membership/grant fixtures exist only in MSW demo data. The real API determines production access.

Settings is available through the sidebar or account menu at `/account`. Profile fields and photo uploads are local previews; email is read-only because there is no email-update endpoint. Security uses the existing password policy, explains that direct password changes are unsupported, links to password reset, and signs out through the existing auth flow. Notification switches are temporary page state and do not change delivery. Appearance applies across the application, persists only the theme choice in localStorage, and follows OS changes when System Default is selected. No profile edits, images, or passwords are stored in browser storage or sent to invented API endpoints.

The `frontend-updates` branch adds an accessible home/project navigation drawer that is available from the top bar at every window size. The dashboard includes linked summary cards, recent projects, assignments, the existing work-trends chart, and recent activity sourced from project notifications. `/projects`, `/my-items`, and `/notifications` provide working list views. Project overview uses existing summary data; drawings, members, reports, project settings, and project-wide item management remain explicit placeholders. Reports honor project read grants; project settings require the current project's Admin role. Both navigation and route rendering enforce these checks.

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
