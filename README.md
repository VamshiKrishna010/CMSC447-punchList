# CMSC447-punchList

PunchList's React frontend is in `frontend/`, built from [README copy.md](README%20copy.md).

Run locally with Node.js 22.12+ (Node.js 24 recommended):

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite. Development starts with the mock API enabled, so no backend is needed.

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
