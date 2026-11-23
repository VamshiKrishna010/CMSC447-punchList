# Drawing pin placement

The existing viewer now links existing project punch items through working backend storage. Admins and Power Collaborators can place, move, and remove pins; Collaborators see only assigned item pins and cannot modify them. All routes resolve current project membership independently. Item detail reads and project item lists also enforce collaborator ownership server-side.

## Run against the backend

From `backend`, apply the migration before starting the API:

```powershell
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

From `frontend`, run `npm.cmd run dev:api`. The normal `npm.cmd run dev` uses isolated MSW demo data; demo persistence is not production database persistence. Do not reset or reseed an existing database to apply this change.

## Workflow

**Create an item on the drawing (SRS 4.5.1, Use Case 2).** Admins and Power Collaborators click **+ Add Item** in the viewer toolbar (Collaborators don't see it; the API returns 403). The hint "Tap the location of the issue." appears; Esc or Cancel exits. Tapping the drawing places a temporary pin and records its page and x/y as 0–1 ratios of the drawing, so the location is the same at any zoom. The item form (`CreateItemPanel.tsx`) slides in beside the drawing with every 4.5.2 field: title and category are required and validated as you type; due date must be today or later; assignees come from project members. Tapping again moves the temporary pin, also on another page. Save sends one `POST /projects/{id}/punch-items` with the `pin`, so the item and pin are created together. The new red numbered pin appears and its details open. If the save fails, the form and pin stay and Save retries. Photos picked in the form (Take Photo / Choose from Library) show as previews and upload right after the item saves; a photo that fails keeps the item and shows Retry in the item's details (`features/items/ItemPhotos.tsx`).

**Link a pin to an existing item.** Items may exist without a pin (created on the Punch Items page before this flow, or after Remove Pin). Open a project drawing, click Place Pin, click the page or choose its center, search/select an existing item, and Save Pin. The dialog includes drawing/page, item ID, title, status, assignee, and editable percentage coordinates. Cancel or Escape discards the preview without writing. Failed saves retain the preview and entered values, and duplicate submits are guarded.

Click a saved pin for details/photos and full-item navigation. Move Pin previews another position on the same page and reuses PATCH; the original saved location remains until confirmation. Remove Pin requires confirmation and removes only the location, preserving the item, photos, comments, and history. Item details show View on Drawing only when a permitted pin exists. Its deep link selects the correct page, centers/highlights the pin, and opens details. Small screens use a closable bottom sheet.

## API and schema

- Existing GET drawing and project-item endpoints load pins and permitted items.
- `POST /drawings/{drawing_id}/pins` accepts `{punch_item_id, page_number, x, y}` and returns the saved PinOut. Same-project, active item/drawing, bounds, page, role, and project writeability are checked. An identical retry returns the same pin. A different active location returns 409.
- Existing `PATCH /pins/{pin_id}` saves movement.
- `DELETE /pins/{pin_id}` unlinks and deletes the pin without deleting the item.
- Existing item creation accepts an omitted/null pin; item and assignment responses return nullable drawing references, and item responses return nullable pins. Lists, status updates, reports and the frontend handle unpinned items.

Migration 0002 makes PunchItem.pin_id nullable while retaining its unique foreign key. Existing pins/items remain intact. One active pin per item is the existing model's policy; remove a location before linking a different drawing. Multiple locations per item would require a separate schema change, so no location chooser is shown. Pin link/remove operations append existing Edited history actions with operation details, and all pin writes increment item versions. Drawing colors are derived from current item status rather than the legacy stored color.

SQLite migration recreates the item table with foreign keys temporarily disabled outside the migration transaction, checks referential integrity, then restores enforcement. Migration tests exercise a populated database and preserve history. Downgrade refuses unpinned items instead of deleting data. PostgreSQL retains transactional ALTER behavior; PostgreSQL execution is not covered by local SQLite tests.

Current statuses are Open (red #DC2626), In Progress (yellow #EAB308), and Completed (green #16A34A). Requested Ready for Review blue and verified Closed require a workflow migration; those states are not fabricated. Pin labels/icons supplement color and the viewer explains the current workflow.

## Verification

Backend tests exercise real Alembic schemas, role/assignment restrictions, cross-project rejection, page/coordinate bounds, idempotent creation, move/delete/relink, preserved items/history, and migration compatibility. Frontend tests exercise previews, cancel, failed saves, links, colors, and permission-aware controls.

`scripts/verify-pin-placement.mjs` runs against the real API with mocks disabled. It creates an item, uploads a two-page PDF, links a pin, retries an injected failure, tests duplicate protection, reloads, zooms/pans/resizes, follows View on Drawing, moves/removes the pin and verifies the item remains. It uses the temporary Playwright setup described in the frontend README and writes `verification/pin-placement-report.json`.

MSW mirrors these same operations for isolated UI testing and keeps demo item/pin relationships in sessionStorage across reloads. Production authorization never uses those records.
