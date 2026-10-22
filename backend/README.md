# PunchList backend

FastAPI REST API for PunchList, built from `PunchList_SRS_v1_0` and the Architectural Design doc. It serves the contract the React app in `frontend/` expects (frontend spec Section 11) plus the rest of the SRS feature set.

Stack: Python 3.12+, FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, Argon2 password hashing, PyJWT, pypdf + ReportLab (exports), pypdfium2 (drawing thumbnails). SQLite for local development; PostgreSQL in deployment.

## Run locally

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env
.venv\Scripts\python -m app.seed --reset      # migrate (Alembic) and load demo data
.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

- API: `http://localhost:8000/api`. Interactive OpenAPI docs: `http://localhost:8000/api/docs`.
- Run the frontend against it: `cd frontend; npm run dev:api` (Vite proxies `/api` to port 8000). `npm run dev` still uses the MSW mocks.
- Demo accounts (password `Retrievers2026`): `dana.whitfield@umbc.test` (Admin on ENG lab, workspace admin), `marcus.lee@chesapeakemech.test` (Collaborator), `priya.shah@umbc.test` (Power Collaborator), `jordan.ellis@ellisarch.test`. `locked@umbc.test` is locked for 15 minutes after seeding; `inactive@umbc.test` is deactivated.
- Emails (reset links, invitations, notifications) are printed to the server log until `SMTP_HOST` is set.

## Checks

Drawing pin placement uses migration `0002`: existing items may be unpinned, linked through `POST /drawings/{id}/pins`, moved through the existing PATCH route, and unlinked through `DELETE /pins/{id}` without deleting work or history. Apply `.venv\Scripts\python -m alembic upgrade head` before starting an existing installation; do not reset its database. One active pin per item remains the supported model. See `frontend/src/features/drawings/README.md` for contracts and verification.

```powershell
.venv\Scripts\python -m pytest              # 120 tests
.venv\Scripts\python -m pytest --cov=app    # 85% coverage (SRS 8.10.2 asks for 70%)
.venv\Scripts\ruff check app tests alembic
.venv\Scripts\ruff format --check app tests alembic/env.py
```

Tests run every case against a fresh in-memory database built by the real Alembic migration. They cover the full role matrix (SRS 8.1.3), cross-project ID access (8.1.4), business rules, history entries (8.3.1), and the frontend response shapes.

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
- Collaborator item reads and drawing pins are restricted to assigned work on the backend as well as the frontend. The existing Completed workflow remains; independently verified Closed and Ready for Review states are not implemented.
- The workspace flag `is_system_admin` was added so a fresh install can create its first project (SRS gives project creation to Admins, who are per-project).
