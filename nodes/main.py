"""CubeSat Node Service — storage node REST API.

Provides endpoints for:
  - Health checks with capacity and latency metrics
  - Fragment storage with hash verification
  - Fragment retrieval
  - Storage statistics

Each node maintains its own local filesystem-based storage and
simulates network latency based on BASE_LATENCY_MS configuration.
"""

import asyncio
import base64

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse

from .config import config
from .models import (
    StoreChunkRequest,
    StoreChunkResponse,
    HealthResponse,
    StatsResponse,
)
from .storage import storage


app = FastAPI(title="CubeSat Node Service")


async def simulate_latency():
    await asyncio.sleep(config.base_latency_ms / 1000)


@app.get("/health", response_model=HealthResponse)
async def health():
    await simulate_latency()

    return HealthResponse(
        node_id=config.node_id,
        status="online",
        storage_used_mb=storage.storage_used_mb(),
        max_storage_mb=config.max_storage_mb,
        base_latency_ms=config.base_latency_ms,
        fragment_count=storage.total_chunks(),
    )


@app.post("/store_chunk", response_model=StoreChunkResponse)
async def store_chunk(request: StoreChunkRequest):
    await simulate_latency()

    try:
        storage.write_chunk(
            chunk_id=request.chunk_id,
            data_b64=request.data,
            expected_hash=request.hash,
        )

        return StoreChunkResponse(
            node_id=config.node_id,
            chunk_id=request.chunk_id,
            status="stored",
        )

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/get_chunk/{chunk_id}")
async def get_chunk(chunk_id: str):
    await simulate_latency()

    data = storage.read_chunk(chunk_id)

    if data is None:
        raise HTTPException(status_code=404, detail="Chunk not found")

    return JSONResponse(
        content={
            "node_id": config.node_id,
            "chunk_id": chunk_id,
            "data": base64.b64encode(data).decode(),
        }
    )


@app.get("/stats", response_model=StatsResponse)
async def stats():
    await simulate_latency()

    return StatsResponse(
        node_id=config.node_id,
        total_chunks=storage.total_chunks(),
        storage_used_mb=storage.storage_used_mb(),
    )


@app.get("/chunks")
async def list_chunks():
    """List all stored fragments with their sizes."""
    await simulate_latency()
    chunks = []
    for path in storage.base_path.glob("*.chunk"):
        chunks.append({
            "chunk_id": path.stem,
            "size_bytes": path.stat().st_size,
        })
    chunks.sort(key=lambda c: c["chunk_id"])
    return {"node_id": config.node_id, "chunks": chunks}


@app.delete("/chunks/{chunk_id}")
async def delete_chunk(chunk_id: str):
    """Delete a single fragment from this node."""
    await simulate_latency()
    path = storage.base_path / f"{chunk_id}.chunk"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Chunk not found")
    path.unlink()
    return {"node_id": config.node_id, "chunk_id": chunk_id, "deleted": True}


@app.delete("/purge")
async def purge():
    """Delete ALL fragments from this node."""
    await simulate_latency()
    count = 0
    for path in storage.base_path.glob("*.chunk"):
        path.unlink()
        count += 1
    return {"node_id": config.node_id, "deleted_chunks": count}