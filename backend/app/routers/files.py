"""Signed upload/download endpoint for LocalStorage (stands in for MinIO pre-signed URLs).

The token alone authorizes one operation on one key until it expires (SRS 8.1.5); there is
no other public path to stored files."""

import mimetypes
from urllib.parse import quote

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, Response

from ..config import get_settings
from ..errors import ApiError
from ..security import read_signed_payload
from ..storage import LocalStorage, get_storage

router = APIRouter(prefix="/files", tags=["files"], include_in_schema=False)


def _payload(token: str, op: str) -> dict:
    payload = read_signed_payload(token)
    if not payload or payload.get("op") != op or not isinstance(payload.get("k"), str):
        raise ApiError(403, "url_invalid", "This file link is invalid or has expired.")
    return payload


def _path(storage: LocalStorage, key: str):
    try:
        return storage.path(key)
    except ValueError:
        raise ApiError(403, "url_invalid", "This file link is invalid or has expired.") from None


def _local() -> LocalStorage:
    storage = get_storage()
    if not isinstance(storage, LocalStorage) or get_settings().storage_backend != "local":
        raise ApiError(404, "not_found", "Not found.")
    return storage


@router.put("/{token}", status_code=204)
async def upload(token: str, request: Request):
    payload = _payload(token, "put")
    storage = _local()
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if content_type != payload.get("ct"):
        raise ApiError(415, "content_type_mismatch", f"Upload with Content-Type {payload.get('ct')}.")
    limit = int(payload.get("max", 0))
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise ApiError(413, "file_too_large", "The file is larger than allowed.")
    chunks, total = [], 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise ApiError(413, "file_too_large", "The file is larger than allowed.")
        chunks.append(chunk)
    if total == 0:
        raise ApiError(422, "empty_file", "The file is empty.")
    _path(storage, payload["k"])
    storage.write(payload["k"], b"".join(chunks), content_type)
    return Response(status_code=204)


@router.get("/{token}")
def download(token: str):
    payload = _payload(token, "get")
    storage = _local()
    path = _path(storage, payload["k"])
    if not path.is_file():
        raise ApiError(404, "not_found", "This file no longer exists.")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    headers = {"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"}
    if payload.get("fn"):
        headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(payload['fn'])}"
    return FileResponse(path, media_type=media_type, headers=headers)
