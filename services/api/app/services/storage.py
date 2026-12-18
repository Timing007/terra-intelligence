"""Content-addressed object storage service (local disk + S3-ready interface)."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

import numpy as np

from app.core.config import settings
from terra_core.io.validation import safe_resolve_path
from terra_core.provenance import compute_sha256_bytes


class StorageService:
    def __init__(self, base_dir: Path | None = None) -> None:
        self.base_dir = (base_dir or settings.storage_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def put_bytes(self, key: str, data: bytes) -> tuple[str, str]:
        target = safe_resolve_path(self.base_dir, key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return key, compute_sha256_bytes(data)

    def get_bytes(self, key: str) -> bytes:
        target = safe_resolve_path(self.base_dir, key)
        if not target.exists():
            raise FileNotFoundError(f"Storage object not found: {key}")
        return target.read_bytes()

    def save_npz(self, key: str, **arrays: Any) -> tuple[str, str, int]:
        buf = io.BytesIO()
        np.savez_compressed(buf, **arrays)
        raw = buf.getvalue()
        stored_key, checksum = self.put_bytes(key, raw)
        return stored_key, checksum, len(raw)

    def load_npz(self, key: str) -> dict[str, np.ndarray]:
        raw = self.get_bytes(key)
        buf = io.BytesIO(raw)
        with np.load(buf, allow_pickle=False) as archive:
            return {k: archive[k] for k in archive.files}

    def total_usage_bytes(self) -> int:
        if not self.base_dir.exists():
            return 0
        return sum(p.stat().st_size for p in self.base_dir.rglob("*") if p.is_file())


storage = StorageService()
