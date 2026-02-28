"""Filesystem-based fragment storage manager for FS-Lite nodes.

Manages local storage operations:
  - Fragment persistence with hash verification
  - Capacity tracking and enforcement
  - Fragment retrieval
  - Storage statistics

Each fragment is stored as a separate .chunk file with base64 encoding.
"""

import base64
import hashlib
from pathlib import Path
from typing import Optional

from .config import config


class StorageManager:
    def __init__(self):
        self.base_path: Path = config.storage_path
        self.max_storage_bytes = config.max_storage_mb * 1024 * 1024

    def _get_chunk_path(self, chunk_id: str) -> Path:
        return self.base_path / f"{chunk_id}.chunk"

    def _current_storage_usage(self) -> int:
        total = 0
        for file in self.base_path.glob("*.chunk"):
            total += file.stat().st_size
        return total

    def has_capacity_for(self, data_bytes: bytes) -> bool:
        return (self._current_storage_usage() + len(data_bytes)) <= self.max_storage_bytes

    def verify_hash(self, data_bytes: bytes, expected_hash: str) -> bool:
        computed = hashlib.sha256(data_bytes).hexdigest()
        return computed == expected_hash

    def write_chunk(self, chunk_id: str, data_b64: str, expected_hash: str) -> bool:
        data_bytes = base64.b64decode(data_b64)

        if not self.verify_hash(data_bytes, expected_hash):
            raise ValueError("Hash mismatch")

        if not self.has_capacity_for(data_bytes):
            raise ValueError("Insufficient storage capacity")

        chunk_path = self._get_chunk_path(chunk_id)

        with open(chunk_path, "wb") as f:
            f.write(data_bytes)

        return True

    def read_chunk(self, chunk_id: str) -> Optional[bytes]:
        chunk_path = self._get_chunk_path(chunk_id)

        if not chunk_path.exists():
            return None

        with open(chunk_path, "rb") as f:
            return f.read()

    def total_chunks(self) -> int:
        return len(list(self.base_path.glob("*.chunk")))

    def storage_used_mb(self) -> float:
        return round(self._current_storage_usage() / (1024 * 1024), 3)


storage = StorageManager()