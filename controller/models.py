from pydantic import BaseModel
from typing import List

class NodeStatus(BaseModel):
    node_id: str
    url: str
    status: str
    storage_used_mb: float | None = None
    max_storage_mb: int | None = None
    base_latency_ms: int | None = None

class ClusterStatus(BaseModel):
    total_nodes: int
    online_nodes: int
    nodes: List[NodeStatus]

class UploadResponse(BaseModel):
    file_id: str