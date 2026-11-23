# Deploying PunchList with Docker (SRS 2.3.2)

This folder runs the whole app on one server with Docker Compose:

- **postgres**: PostgreSQL 16, data in the `pgdata` volume.
- **backend**: the FastAPI API (`backend/Dockerfile`). It applies Alembic migrations on start, then serves on port 8000 inside the network. Uploaded files live in the `storage` volume.
- **web**: Caddy serving the built React app (`frontend/Dockerfile`) and proxying `/api/*` to the backend. It is the only service with public ports (80 and 443), and it gets HTTPS certificates automatically when `SITE_ADDRESS` is a domain.

The local development setup in the root `docker-compose.yml` is separate and unchanged.

## What you need

- A Linux server with Docker Engine and the Compose plugin (any small VM works: 2 GB RAM, 1-2 vCPUs).
- Ports 80 and 443 open to the internet.
- For HTTPS, a domain name whose DNS A record points at the server.

## First deploy

```bash
git clone https://github.com/VamshiKrishna010/CMSC447-punchList.git punchlist
cd punchlist/deploy
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # run twice: JWT_SECRET and POSTGRES_PASSWORD
nano .env                                                        # set SITE_ADDRESS, APP_BASE_URL and the two secrets
docker compose up -d --build
docker compose ps                                                # backend should become "healthy"
```

Open `APP_BASE_URL` in a browser. The API docs are at `/api/docs`.

With `ENVIRONMENT=production`, the API refuses to start if `JWT_SECRET` is a default or example value, and the demo seed refuses to run.

### No domain yet (plain HTTP on the server's IP)

Set `SITE_ADDRESS=:80`, `APP_BASE_URL=http://<server-ip>` and `COOKIE_SECURE=false`. Browsers drop `Secure` cookies over plain HTTP, so without that last setting people are signed out when their 15-minute access token expires. Switch back to a domain and `COOKIE_SECURE=true` for real use.

### Demo data for a class demo

The seed script only runs outside production. For a demo server with the demo accounts:

```bash
# in deploy/.env: ENVIRONMENT=staging
docker compose up -d
docker compose run --rm backend python -m app.seed
```

Then sign in as `dana.whitfield@umbc.test` / `Retrievers2026`. Those credentials are public in this repo, so don't use them on a server with real data.

## Updating

```bash
cd punchlist && git pull
cd deploy && docker compose up -d --build
```

Migrations run automatically when the backend starts.

## Day-to-day

```bash
docker compose logs -f backend                                  # API logs (emails are logged here when SMTP_HOST is empty)
docker compose exec postgres pg_dump -U punchlist punchlist > backup.sql   # database backup
docker compose down                                             # stop, keeping data
```

`docker compose down -v` also deletes the database, uploaded files and certificates.

## Notes

- Run one backend container. The email and reminder scheduler runs inside the API process, so a second copy would send every email twice.
- Files are stored on the `storage` volume (`STORAGE_BACKEND=local`). MinIO/S3 is not part of this stack yet.
- Email: set the `SMTP_*` values in `.env` to send real email. Without them, messages only appear in the backend log.
