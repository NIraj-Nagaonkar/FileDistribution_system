"""Pydantic models for FS-Lite controller API requests and responses.

Defines schemas for cluster status, file operations, and node health.
"""

from pydantic import BaseModel
from typing import List


class NodeStatus(BaseModel):
    node_id: str
    url: str
    status: str
    storage_used_mb: float | None = None
    max_storage_mb: int | None = None
    base_latency_ms: int | None = None
    fragment_count: int = 0

class ClusterStatus(BaseModel):
    total_nodes: int
    online_nodes: int
    nodes: List[NodeStatus]

class UploadResponse(BaseModel):
    file_id: str


class FileInfo(BaseModel):
    file_id: str
    filename: str | None = None
    original_size: int = 0
    compressed_size: int = 0
    file_hash: str = ""
    merkle_root: str = ""
    total_chunks: int = 0
    group_count: int = 0
    K: int = 2
    N: int = 0
    created_at: str = ""


class FileListResponse(BaseModel):
    total: int
    files: List[FileInfo]