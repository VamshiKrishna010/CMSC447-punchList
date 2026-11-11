"""Object storage behind pre-signed URLs (SRS 7.3.3, 8.1.5).

Two backends share one interface:
- LocalStorage keeps files on disk and serves them through signed, expiring URLs on
  this API (/api/files/{token}). It behaves like S3 pre-signed URLs, so the client code
  is identical for both backends.
- S3Storage targets MinIO or any S3-compatible service (requires `pip install boto3`).
"""

import math
import uuid
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

from .config import get_settings
from .security import sign_payload


class Storage:
    def presign_put(self, key: str, content_type: str, max_bytes: int) -> tuple[str, datetime]:
        raise NotImplementedError

    def presign_get(self, key: str, filename: str | None = None) -> str:
        raise NotImplementedError

    def size(self, key: str) -> int | None:
        raise NotImplementedError

    def read(self, key: str) -> bytes:
        raise NotImplementedError

    def write(self, key: str, data: bytes, content_type: str) -> None:
        raise NotImplementedError

    def delete(self, key: str) -> None:
        raise NotImplementedError


def new_key(prefix: str, extension: str) -> str:
    return f"{prefix}/{uuid.uuid4().hex}{extension}"


def _stable_expiry(seconds: int) -> datetime:
    """Round expiry down to a time bucket so repeated reads within the bucket return the
    same URL (so polled pages don't reload images), while no URL outlives `seconds`."""
    bucket = max(60, seconds // 3)
    now = datetime.now(UTC).timestamp()
    return datetime.fromtimestamp(math.floor(now / bucket) * bucket + seconds, UTC)


class LocalStorage(Storage):
    def __init__(self, root: Path, base_url: str, ttl: int):
        self.root = root
        self.base_url = base_url.rstrip("/")
        self.ttl = ttl
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, key: str) -> Path:
        resolved = (self.root / key).resolve()
        if self.root.resolve() not in resolved.parents:
            raise ValueError("invalid storage key")
        return resolved

    def presign_put(self, key, content_type, max_bytes):
        expires = datetime.now(UTC) + timedelta(seconds=self.ttl)
        token = sign_payload({"k": key, "op": "put", "ct": content_type, "max": max_bytes}, expires)
        return f"{self.base_url}/files/{token}", expires

    def presign_get(self, key, filename=None):
        payload = {"k": key, "op": "get"}
        if filename:
            payload["fn"] = filename
        token = sign_payload(payload, _stable_expiry(self.ttl))
        return f"{self.base_url}/files/{token}"

    def size(self, key):
        path = self.path(key)
        return path.stat().st_size if path.is_file() else None

    def read(self, key):
        return self.path(key).read_bytes()

    def write(self, key, data, content_type):
        path = self.path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def delete(self, key):
        self.path(key).unlink(missing_ok=True)


class S3Storage(Storage):  # pragma: no cover - needs a running MinIO/S3 service
    def __init__(self):
        import boto3  # optional dependency

        settings = get_settings()
        self.bucket = settings.s3_bucket
        self.ttl = settings.presigned_url_seconds
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            region_name=settings.s3_region,
        )

    def presign_put(self, key, content_type, max_bytes):
        url = self.client.generate_presigned_url(
            "put_object",
            Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=self.ttl,
        )
        return url, datetime.now(UTC) + timedelta(seconds=self.ttl)

    def presign_get(self, key, filename=None):
        params = {"Bucket": self.bucket, "Key": key}
        if filename:
            params["ResponseContentDisposition"] = f"attachment; filename*=UTF-8''{quote(filename)}"
        return self.client.generate_presigned_url("get_object", Params=params, ExpiresIn=self.ttl)

    def size(self, key):
        from botocore.exceptions import ClientError

        try:
            return self.client.head_object(Bucket=self.bucket, Key=key)["ContentLength"]
        except ClientError:
            return None

    def read(self, key):
        return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def write(self, key, data, content_type):
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

    def delete(self, key):
        self.client.delete_object(Bucket=self.bucket, Key=key)


@lru_cache
def get_storage() -> Storage:
    settings = get_settings()
    if settings.storage_backend == "s3":
        return S3Storage()
    return LocalStorage(settings.storage_dir, settings.public_base_url, settings.presigned_url_seconds)
