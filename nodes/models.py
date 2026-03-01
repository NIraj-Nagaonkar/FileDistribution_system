"""Pydantic models for FS-Lite storage node API.

Defines request/response schemas for fragment storage operations
and health monitoring.
"""

from pydantic import BaseModel, Field


class StoreChunkRequest(BaseModel):
    chunk_id: str = Field(..., description="Unique chunk identifier")
    data: str = Field(..., description="Base64 encoded chunk data")
    hash: str = Field(..., description="SHA256 hash of original chunk")


class StoreChunkResponse(BaseModel):
    node_id: str
    chunk_id: str
    status: str


class HealthResponse(BaseModel):
    node_id: str
    status: str
    storage_used_mb: float
    max_storage_mb: int
    base_latency_ms: int #temopral latency in ms to simulate processing time
    fragment_count: int = 0


class StatsResponse(BaseModel):
    node_id: str
    total_chunks: int
    storage_used_mb: float