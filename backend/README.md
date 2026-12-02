# PunchList backend

FastAPI REST API for PunchList, built from `PunchList_SRS_v1_0` and the Architectural Design doc. It serves the contract the React app in `frontend/` expects (frontend spec Section 11) plus the rest of the SRS feature set.

Stack: Python 3.12+, FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, Argon2 password hashing, PyJWT, pypdf + ReportLab (exports), pypdfium2 (drawing thumbnails). PostgreSQL 16 through Docker Compose for local development (SRS 2.3.2, 6.3.6), with SQLite as a fallback.

## Run locally

You need Python 3.12+ and Docker Desktop (or Docker Engine). Only the database runs in Docker; the API and frontend run on your machine.

**1. Start PostgreSQL** from the repository root, and wait until `docker compose ps` shows `healthy`:

```bash
docker compose up -d
docker compose ps
```

**2. Install and configure** the first time. Already have a `backend/.env`? Skip the copy and add the `DATABASE_URL` line from `.env.example` to it.

macOS/Linux:

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
cp .env.example .env
```

Windows (PowerShell):

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env
```

**3. Migrate, seed, and run the API** from `backend/`. `app.seed --reset` runs the Alembic migrations and then loads demo data, replacing anything already in the database.

macOS/Linux:

```bash
.venv/bin/python -m app.seed --reset
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Windows (PowerShell):

```powershell
.venv\Scripts\python -m app.seed --reset
.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

To apply new migrations without touching your data, run `.venv/bin/alembic upgrade head` (`.venv\Scripts\alembic upgrade head` on Windows). Schema changes only ever go through Alembic migrations, never by editing the database directly (SRS 6.3.6).

**Stop or reset the database** from the repository root (the same on every OS):

```bash
docker compose stop      # stop the database and keep its data
docker compose down      # remove the container and keep its data
docker compose down -v   # remove the container and DELETE all data; then repeat steps 1 and 3
```

**Port 5432 already in use?** A PostgreSQL installed directly on your machine is probably running. Stop that service, or `docker compose up -d` will fail or the API will reach the wrong server.

**No Docker?** Comment out `DATABASE_URL` in `backend/.env` and repeat step 3. The app falls back to a SQLite file at `backend/punchlist.db`.

- API: `http://localhost:8000/api`. Interactive OpenAPI docs: `http://localhost:8000/api/docs`.
- Run the frontend against it: `cd frontend; npm run dev:api` (Vite proxies `/api` to port 8000). `npm run dev` still uses the MSW mocks.
- Demo accounts (password `Retrievers2026`): `dana.whitfield@umbc.test` (Admin on ENG lab, workspace admin), `marcus.lee@chesapeakemech.test` (Collaborator), `priya.shah@umbc.test` (Power Collaborator), `jordan.ellis@ellisarch.test`. `locked@umbc.test` is locked for 15 minutes after seeding; `inactive@umbc.test` is deactivated.
- Emails (reset links, invitations, notifications) are printed to the server log until `SMTP_HOST` is set.

## Checks

Every punch item has exactly one pin (SRS BR-01, 6.2.9). Items are created with their pin in one `POST /projects/{id}/punch-items` (a request without `pin` returns 422 `validation`), pins move through `PATCH /pins/{id}`, and `DELETE /pins/{id}` returns 409 `pin_required`. The old link route `POST /drawings/{id}/pins` is gone. Migration `0004` makes `punch_item.pin_id` NOT NULL. See `frontend/src/features/drawings/README.md` for contracts and verification.

**Action for existing local databases (migration 0004).** Run `.venv/bin/alembic upgrade head` (Windows: `.venv\Scripts\alembic upgrade head`). If any item has no pin (created on the old Punch Items page, or after the old Remove Pin), the upgrade stops, changes nothing, and lists them, for example `ENG first floor lab renovation #31, #32`. Then either:

- **Demo data:** run `python -m app.seed --reset`. It now drops every table directly instead of running the downgrades, so it works even on a database with unpinned items.
- **Data you want to keep:** before pulling this change, open each listed item's drawing on your current build, use Place Pin to give it a location, then pull and upgrade. After this change there is no way to add a pin to an existing item.

macOS/Linux:

```bash
.venv/bin/python -m pytest              # 134 tests on in-memory SQLite; no Docker needed
.venv/bin/python -m pytest --cov=app    # 85% coverage (SRS 8.10.2 asks for 70%)
.venv/bin/ruff check app tests alembic
.venv/bin/ruff format --check app tests alembic/env.py

# The same tests on PostgreSQL (the database must be running):
TEST_DATABASE_URL=postgresql+psycopg://punchlist:punchlist@127.0.0.1:5432/punchlist .venv/bin/python -m pytest
```

Windows (PowerShell):

```powershell
.venv\Scripts\python -m pytest              # 134 tests on in-memory SQLite; no Docker needed
.venv\Scripts\python -m pytest --cov=app    # 85% coverage (SRS 8.10.2 asks for 70%)
.venv\Scripts\ruff check app tests alembic
.venv\Scripts\ruff format --check app tests alembic/env.py

# The same tests on PostgreSQL (the database must be running):
$env:TEST_DATABASE_URL = "postgresql+psycopg://punchlist:punchlist@127.0.0.1:5432/punchlist"
.venv\Scripts\python -m pytest
Remove-Item Env:TEST_DATABASE_URL
```

`TEST_DATABASE_URL` is read from the shell only, never from `.env`. On PostgreSQL, the tests use that URL only to create and drop throwaway `punchlist_test_*` databases, so your development data is not touched.

Tests run every case against a fresh database built by the real Alembic migration. They cover the full role matrix (SRS 8.1.3), cross-project ID access (8.1.4), business rules, history entries (8.3.1), and the frontend response shapes.

## Layout

```
app/
  main.py          app factory, routers, in-process scheduler
  config.py        settings from environment / .env
  models.py        SQLAlchemy models (SRS 6.2)
  schemas.py       request/response bodies
  permissions.py   SRS Table 4.1 role matrix
  deps.py          auth + per-project authorization
  storage.py       signed-URL object storage (local or S3/MinIO)
  routers/         auth, me, users, projects, drawings, items, notifications, exports, files
  services/        item rules, activity log, notifications/email, reports, exports, trends, jobs
  seed.py          demo data (python -m app.seed)
  jobs.py          run reminders/cleanup/email once (python -m app.jobs)
alembic/           migrations (schema changes only through migrations, SRS 6.3.6)
tests/
```

## Design notes

- **Auth.** 15-minute JWT access token in the response body; 7-day refresh token in an httpOnly, SameSite=Strict cookie scoped to `/api/auth`, rotated on every refresh with reuse detection.
- **Authorization.** Every route resolves the caller's membership. Non-members get 404 (IDs can't be probed); members without the role get 403.
- **History.** `activity_history` is append-only, enforced in the ORM and by database triggers (BR-08). Item changes and their history entries share one transaction.
- **Files.** Clients upload and download through pre-signed URLs that expire within 15 minutes. Records are created only after the upload is confirmed.
- **Errors.** Every error body is `{"detail": {"code", "message"}}`. The frontend shows its own copy keyed by `code`.

## Where this differs from the SRS (decide as a team)

- Background jobs (exports, emails, reminders) run in-process (FastAPI background tasks plus an asyncio scheduler), not on Celery + Redis (SRS 7.3.5). The job functions in `services/jobs.py` and `services/exports.py` are ready to be wrapped as Celery tasks.
- The MinIO/S3 storage adapter (`S3Storage`) is written but untested; tests and local runs use `LocalStorage`.
- Collaborator item reads and drawing pins are restricted to assigned work on the backend as well as the frontend. Ready for Review and independently verified Closed states are enforced by the backend; only project Admins approve, reject, or reopen work.
- The workspace flag `is_system_admin` was added so a fresh install can create its first project (SRS gives project creation to Admins, who are per-project).
