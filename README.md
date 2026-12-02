# CMSC447-punchList

PunchList's React frontend is in `frontend/` and its FastAPI backend is in `backend/` (see [backend/README.md](backend/README.md)).

Run locally with Node.js 22.12+ (Node.js 24 recommended):

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite. Development starts with the mock API enabled, so no backend is needed.

To run against the real API instead, start the backend and use `npm run dev:api`. The same demo accounts are seeded by `python -m app.seed --reset`.

### Backend with PostgreSQL

The API uses PostgreSQL 16 from `docker-compose.yml`, so you need Docker Desktop (or Docker Engine) and Python 3.12+. First-time setup, from the repository root:

macOS/Linux:

```bash
docker compose up -d
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
cp .env.example .env
.venv/bin/python -m app.seed --reset
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Windows (PowerShell):

```powershell
docker compose up -d
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env
.venv\Scripts\python -m app.seed --reset
.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

Use `docker compose stop` to stop the database and keep its data, or `docker compose down -v` to delete everything and start over. No Docker? [backend/README.md](backend/README.md) explains the SQLite fallback, along with migrations and running the tests on both databases.

Demo sign-in:

| Email | Password | Demo |
| --- | --- | --- |
| `dana.whitfield@umbc.test` | `Retrievers2026` | Admin dashboard with five assigned items |
| `marcus.lee@chesapeakemech.test` | `Retrievers2026` | Collaborator dashboard with three assigned items |

Use the exact demo credentials above. There is no public sign-up. Other accounts are rejected by the mock API. `locked@umbc.test` and `inactive@umbc.test` deliberately show account error states.

Checks, run from `frontend/`:

```powershell
npm run build
npm run test:run
npm run lint
```

See [frontend setup and backend handoff](frontend/README.md) and [verification results](frontend/VERIFICATION.md).


## Status and what's left to do

Branch `backend-baseversion` adds the backend and wires the frontend's Punch Items, Item detail, Members, and Reports pages to it. Last verified: backend 120/120 tests passing (85% coverage, ruff clean); frontend builds, lints, and typechecks clean; login, dashboard, projects, and notifications verified in Chrome against the live API.

### To finish (known issues)

- [x] Assignment save test passes in mock mode.
- [x] Full frontend suite re-run with the new project status, item edit, and member controls (247 tests passing).
- [ ] Frontend tests are timing-flaky when run in parallel on a loaded machine (MSW delay vs. the 1 s `findBy` timeout); they pass with `npx vitest run --maxWorkers=1`. Consider a longer `asyncUtilTimeout`.
- [x] Formatting drift fixed: `ruff format --check` and `npx prettier --check .` pass, and CI enforces both.
- [ ] The root README previously linked `README copy.md`, but `* copy.*` in `.gitignore` keeps the build spec out of git. Rename it (for example `docs/frontend-build-spec.md`) if the team wants it in the repo.

### Still to build

- [x] Drawing upload UI: Upload Drawing modal, Drawings page, and a Drawings button on Project Overview (SRS 4.4.1–4.4.3). PDF only, 100 MB limit, Admins only; verified against PostgreSQL.
- [x] Drawing viewer with PDF.js: zoom/pan, pages, status-colored pins, + Add Item to create an item and its pin together, and Move Pin (SRS 4.4.4, 4.5.1–4.5.6). Every item has exactly one pin (BR-01): pins can't be removed, and items can't be created without one. Pins move through a Move action and a new click, not by dragging.
- [x] Project create/edit/archive UI, with optional start and expected end dates and Planned, Active, On Hold, and Completed lifecycle status. Existing projects migrate to Active; archive remains a separate read-only state (SCRUM-117).
- [ ] Companies UI on the project settings page. The API exists.
- [x] Add existing users and remove members from the Members page (SCRUM-106). The API also supports invitations; an invitation form is still pending.
- [x] Photo upload on items (SRS 4.6.1, 4.6.3–4.6.5, UC5): Take Photo / Choose from Library, direct-to-storage upload with progress and retry, thumbnails with a full-size view, removal by the uploader or an Admin. Also in the create-item form. HEIC shows a placeholder outside Safari (no server thumbnails yet).
- [x] Photo rules decision (SCRUM-113): Admins and Power Collaborators may add photos to items they can view; Collaborators may add photos only to their assigned items. The uploader or a project Admin may remove a photo. Archived projects and voided items reject uploads. JPEG, PNG, and HEIC are accepted, up to 25 MB each and 10 photos per item. The backend enforces these limits and permissions.
- [x] Edit item details from the item page (SCRUM-100): title, category, description, location, and priority. Assignment and due date remain in the adjacent Assignment form. Closed items must be reopened by an Admin before edits.
- [ ] Video upload (SRS 4.6.2, Could), markup tools (4.7), board view (4.11.6), @mention picker, comment editing, void action.
- [ ] Annotated drawing export button in the viewer (API supports `kind: drawing_pdf`).
- [ ] Settings page: wire profile name, password change, and email notification switches to `PATCH /me`, `POST /me/password`, and `/me/notification-preferences`.
- [x] Production deployment with Docker: PostgreSQL, the API and the web app behind Caddy with automatic HTTPS. See [deploy/README.md](deploy/README.md) (SRS 2.3.2).
- [ ] Add MinIO to the deploy stack (SRS 11), then test `S3Storage` against MinIO. Files use local storage on a Docker volume for now.
- [ ] Move background jobs to Celery + Redis (SRS 7.3.5), or record the in-process scheduler as an accepted deviation.
- [ ] Drawing revisions (SRS 4.4.7, Could) and the 2-minute video length check (needs ffprobe).
- [x] GitHub Actions CI (`.github/workflows/ci.yml`) on every PR: backend ruff + pytest on SQLite and PostgreSQL, frontend Prettier + ESLint + build + Vitest, and Docker image builds (SRS 8.10.1).
- [x] The API refuses to start with `ENVIRONMENT=production` and a default or example `JWT_SECRET` (SRS 8.1.7).
- [ ] Team decision: the frontend limits Collaborators to their own items and "close" to Admins, while the API follows SRS Table 4.1. Align one way or the other.
