# Drawing viewer and pins

Open **Drawings & Pins** inside a project and choose **Open Drawing**. The viewer uses a locally bundled PDF.js worker, renders at the current zoom/device pixel ratio (with a memory cap), supports page navigation, drag/touch pan, zoom/reset/fit, keyboard panning/zooming, and responsive item details. Pin tips use normalized coordinates on the actual page rectangle; toolbar/margins are excluded. Pins and PDF content share one transform. Dragging never places a pin.

PDF, PNG, and JPG uploads are supported up to 100 MB. PNG/JPG sources are embedded without downsampling in a PDF using pdf-lib, since the existing backend accepts PDF only. The list therefore correctly labels stored drawings as PDF. Existing upload-url, binary PUT, and confirm operations are reused. A drawing record is shown only after confirmation succeeds. Failed saves remain retryable and duplicate submissions are prevented.

## Existing backend operations used

- `GET /projects/{project_id}/drawings` for metadata.
- `GET /drawings/{drawing_id}` for a signed file URL and page-specific pins.
- `GET /projects/{project_id}/punch-items?limit=500&offset=...` for authorized item data, paginated. Collaborator requests also pass the supported `assignee_id` filter. Responses are checked again against project and ownership before rendering.
- `GET /punch-items/{item_id}` for details and photos, only after selecting a permitted pin.
- `PATCH /pins/{pin_id}` with `{ "x": 0.42, "y": 0.68, "page_number": 1 }` to persist an existing pin's new location. Its item, drawing and project remain the same.

Drawing access is checked before mounting the viewer. The route verifies that the returned drawing belongs to its project. Only pins matched to permitted project items are mounted; collaborator ownership is checked before requesting and showing details. Central permissions control placement and movement. Archived drawings/projects are read-only. Server authorization remains mandatory: the current backend's collaborator read permissions are broader than this frontend policy and must be aligned by the backend team.

## Backend limits and planned contract (not implemented)

Every existing backend punch item must already have exactly one pin (`PunchItem.pin_id` is non-nullable). There is no pin-create/link or pin-delete operation. The existing move operation cannot change drawings. Consequently:

- **Place Pin** lets a user pick a location and select an existing project item. If that item already has a pin on this drawing, confirmation clearly says it moves the existing pin and saves through the real move endpoint.
- Items from another drawing can be selected to inspect the limitation, but confirmation is disabled. No item is created automatically. Cancel never writes.
- Admins see a disabled **Remove Pin** control explaining the missing operation.
- Power Collaborator upload controls require an explicit optional `access.can_upload_drawings` grant. The current server permits uploads only to Admins; it must implement such a grant before a Power Collaborator upload can succeed. `access.can_reposition_pins: false` can restrict role-permitted movement. These optional response fields do not create APIs or alter the database.

For a later backend implementation, the proposed **planned** link operation is `POST /drawings/{drawing_id}/pins` with `{ "punch_item_id": "existing-item-id", "page_number": 1, "x": 0.42, "y": 0.68 }`. It must verify project/drawing/item membership, role and grants, writable state, page bounds, normalized coordinates, item version/concurrency and the one-pin-per-item policy, and return the existing `PinOut` shape. A **planned** `DELETE /pins/{pin_id}` needs an explicit decision about unpinned items and a reviewed schema migration or alternative representation. Neither operation is called by this frontend.

The current API has `open`, `in_progress`, `completed` only. The viewer derives red/yellow/green from those current item statuses, ignores the server's independent pin `color` field, and labels green **Closed / Completed** in its legend. The blue **Ready for Review** legend entry documents the requested future state; it is not synthesized. `completed` is not claimed to be independently verified Closed. A real ready-for-review/verified-closed workflow requires a coordinated backend status migration, transition rules and frontend contract update.

## Local demo and validation

MSW includes two-page demo plans and the same existing GET/move operations. Demo uploads are stored in IndexedDB and demo pin positions in sessionStorage so they survive page reloads. These stores are used only by development mocks and never determine production roles. Demo file URLs use per-drawing tokens. PDFs are generated/validated with pdf-lib; real rendering still uses PDF.js. User changes to item status are reflected by 5-second polling and cache invalidation.

Unit/component tests cover coordinate invariance, drag rejection, page isolation, filters, details, role boundaries, cross-project rejection, cancel/failed-save behavior, existing-pin persistence, status changes, and upload validation. `scripts/verify-drawing-viewer.mjs` additionally exercises real PDF rendering, zoom/pan/resize alignment, saved positions after browser reload, image upload/conversion, and mobile layouts in installed Chrome. It uses temporary Playwright tools outside app dependencies:

```powershell
$env:PUNCHLIST_QA_DIR = "$env:TEMP\punchlist-drawing-qa"
$env:PUNCHLIST_QA_URL = 'http://127.0.0.1:5180'
node scripts/verify-drawing-viewer.mjs
```

Run the development server with mocks enabled at that URL first. Browser results/screenshots are written under `verification/`. Test outcomes must be assessed from the current run; this file does not assert that unrun checks passed.
