# Drawing pins

Every punch item belongs to one project and is pinned to exactly one location on one page of one drawing (SRS BR-01, 6.2.9). Items are created on a drawing together with their pin, and pins can be moved but never removed. Admins and Power Collaborators create items and move pins; Collaborators see only the pins of items assigned to them and cannot change them. All routes resolve current project membership independently. Item detail reads and project item lists also enforce collaborator ownership on the server.

## Run against the backend

From `backend`, apply the migrations before starting the API:

```powershell
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

From `frontend`, run `npm.cmd run dev:api`. The normal `npm.cmd run dev` uses isolated MSW demo data; demo persistence is not production database persistence. If `alembic upgrade head` stops at migration 0004 because some items have no pin, see the backend README.

## Workflow

**Create an item on the drawing (SRS 4.5.1, Use Case 2).** This is the only way to create a punch item. The Punch Items page links Admins and Power Collaborators to the project's Drawings page. In the viewer they click **+ Add Item** (Collaborators don't see it; the API returns 403). The hint "Tap the location of the issue." appears; Esc or Cancel exits. Tapping the drawing places a temporary pin and records its page and x/y as 0–1 ratios of the drawing, so the location is the same at any zoom. The item form (`CreateItemPanel.tsx`) slides in beside the drawing with every 4.5.2 field: title and category are required and validated as you type; due date must be today or later; assignees come from project members. Tapping again moves the temporary pin, also on another page. Save sends one `POST /projects/{id}/punch-items` with the required `pin`, so the item and pin are created together. The new red numbered pin appears and its details open. If the save fails, the form and pin stay and Save retries. Photos picked in the form (Take Photo / Choose from Library) show as previews and upload right after the item saves; a photo that fails keeps the item and shows Retry in the item's details (`features/items/ItemPhotos.tsx`).

**Move a pin (SRS 4.5.6).** Click a saved pin for details/photos and full-item navigation. **Move Pin** previews another position on the current page (click it, or choose the center and adjust the percentage coordinates) and saves through PATCH; the original location stays until you confirm. Cancel or Escape discards the preview. Failed saves keep the preview and entered values, and duplicate submits are guarded. There is no Remove Pin or Place Pin action: an item can't lose its pin, and there are no unpinned items to link.

Item details show View on Drawing for every permitted item. Its deep link selects the correct page, centers/highlights the pin, and opens details. Small screens use a closable bottom sheet.

## API and schema

- GET drawing and project-item endpoints load pins and permitted items.
- `POST /projects/{id}/punch-items` requires `pin: {drawing_id, page_number, x, y}`. Leaving it out, or sending `null`, returns 422 `validation` with an error at `["body", "pin"]`.
- `PATCH /pins/{pin_id}` moves a pin and logs PinMoved.
- `DELETE /pins/{pin_id}` returns 409 `pin_required` (non-members still get 404).
- `POST /drawings/{drawing_id}/pins` (linking a pin to an existing item) has been removed.
- A drawing with punch items can't be deleted (409 `drawing_has_items`, BR-09); archive it instead.

Migration 0004 makes `punch_item.pin_id` NOT NULL again (it stays a unique foreign key). It refuses to run while any item has no pin and lists those items by project and number; it never guesses locations or deletes data. Its downgrade makes the column nullable again. All pin writes increment item versions. Drawing colors are derived from current item status rather than the legacy stored color.

Current statuses are Open (red #DC2626), In Progress (yellow #EAB308), and Completed (green #16A34A). Requested Ready for Review blue and verified Closed require a workflow migration; those states are not fabricated. Pin labels/icons supplement color and the viewer explains the current workflow.

## Verification

Backend tests run against real Alembic schemas on SQLite and PostgreSQL. They cover pinless creates (422), unpinning (409), the removed link route, move bounds, role/assignment restrictions, BR-09 drawing deletion, the database's NOT NULL constraint, migration 0004 in both directions (including stopping on unpinned items), and `python -m app.seed --reset` run repeatedly. Frontend tests cover item creation from the drawing, Move, the absence of Remove/Place Pin, mock parity with the backend, and permission-aware controls.

`scripts/verify-pin-placement.mjs` runs against the real API with mocks disabled. It uploads a two-page PDF, creates an item with + Add Item (retrying an injected failure and checking duplicate protection), reloads, zooms/pans/resizes, follows View on Drawing, moves the pin, and checks that unpinning returns 409. It uses the temporary Playwright setup described in the frontend README and writes `verification/pin-placement-report.json`.

MSW mirrors these same rules for isolated UI testing and keeps demo item/pin relationships in sessionStorage across reloads. Production authorization never uses those records.
