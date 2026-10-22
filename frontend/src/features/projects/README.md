# Projects and shared project ownership

Projects reuse the authenticated `/projects` membership list and its server-issued IDs. Cards link to `/projects/:projectId`; every overview, setting, item, drawing, pin and member link keeps that same ID. Creating a project uses the ID returned by the server; no frontend ID is generated in API mode. The existing drawing viewer still verifies a drawing's `project_id`, and item routes now reject mismatched project IDs even for Admins.

Supported operations: `GET /projects`, `POST /projects`, `GET /projects/{id}`, `PATCH /projects/{id}`, and existing project-scoped punch-item, drawing, member and activity reads. Creation uses the authenticated `can_create_projects` grant; project editing requires the current membership's Admin permission. The backend independently enforces both. Admins see only projects returned within their authorized membership scope. Project activity is Admin-only, matching the backend. Member counts are fetched only where member visibility is permitted.

Overview work and drawing pins share `useProjectWork` in `drawings/viewerApi.ts`, including pagination, project validation, voided-item exclusion and collaborator assignee filtering. Overview counts include permitted completed items, unlike the dashboard's active-assignment list. Cross-project responses are rejected before showing forms. Mutations refresh membership, detail, activity, item and drawing caches. Desktop and mobile navigation reuse the existing permission-aware Sidebar.

## Backend gaps

The inspected Project model and strict input schemas support name, description, location, companies and archive state. They have no start/end dates or Planned/On Hold/Completed lifecycle. Schedule and status fields are visibly disabled; no unsupported fields are sent or stored. Adding lifecycle/schedule persistence requires a reviewed backend schema and API update, including end >= start validation. Active/Archived accurately reflects existing state. Ready for Review and independently verified Closed item counts are unavailable; Completed is labelled with the existing workflow meaning. No database models were modified.

The existing backend permits broader collaborator item reads than this frontend. Aligning backend ownership restrictions remains required; UI filtering cannot replace server enforcement. There is no member-count field in project summaries, so authorized cards reuse the roster endpoint. A scoped aggregate would avoid per-card roster requests at larger scale.

## Development testing

MSW mirrors existing project create/detail/update/activity endpoints. Demo project records persist in sessionStorage across page refresh in the same browser tab; production uses backend persistence. `projectsFor` merges demo changes into the existing single membership source, so drawing, pin, item and member handlers recognize the same created project. Resetting test fixtures clears only demo project state. Demo records never grant production permissions.

Tests cover search/archive filters, creation and returned-ID child links, edits and read-back, denied writes, failed saves, collaborator counts, and mismatched project responses. Also run existing drawing, access, login, settings and navigation tests. Browser checks should create a project, upload/open a drawing within it, reload, inspect the URL and verify no other project's pins or items appear.

`scripts/verify-projects.mjs` automates that browser flow, sorting, persistence, cross-project rejection and desktop/mobile navigation. It uses the same `PUNCHLIST_QA_DIR` and `PUNCHLIST_QA_URL` setup as the drawing verification script and writes reports/screenshots under `verification/`. The shared test setup allows 10 seconds for asynchronous MSW assertions on slower Windows machines; assertions and permission checks are unchanged.
