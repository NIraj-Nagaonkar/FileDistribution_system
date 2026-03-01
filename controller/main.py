"""FS-Lite Ground Controller — REST API for distributed file operations.

Provides endpoints for:
  - Cluster status monitoring
  - File upload (multi-stage pipeline: compress → chunk → EC → encrypt → distribute)
  - File download (async parallel fetch with streaming response)
  - File management (list, info, delete)
  - Node management (proxy, add, remove, purge, chunks)
  - Pipeline lifecycle (verbose upload/download with stage telemetry)
  - System events feed for the Terminal UI

The controller orchestrates all communication with storage nodes and
maintains a SQLite manifest database with file metadata.
"""

import os
import pathlib
import subprocess
import sys
import time
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from .node_registry import registry
from .models import ClusterStatus, NodeStatus, UploadResponse, FileInfo, FileListResponse
from .metadata import init_db, load_manifest, list_file_ids, delete_manifest
from .services.file_service import upload_file, download_file, upload_file_verbose, download_file_verbose
from .events import add_event, get_events

app = FastAPI(title="Ground Controller")

# CORS — allow the UI dev server (if any) and same-origin requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()
    add_event("INFO", "controller", "Ground Controller initialised")


@app.get("/cluster", response_model=ClusterStatus)
def cluster_status():
    nodes = registry.get_cluster_status()

    total = len(nodes)
    online = sum(1 for n in nodes if n["status"] == "online")

    return ClusterStatus(
        total_nodes=total,
        online_nodes=online,
        nodes=[NodeStatus(**n) for n in nodes],
    )


@app.post("/upload", response_model=UploadResponse)
async def upload(file: UploadFile = File(...)):
    file_bytes = await file.read()

    if not file_bytes:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        result = upload_file(file_bytes, filename=file.filename)
    except ValueError as e:
        add_event("CRIT", "controller", f'Upload failed: {e}')
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        add_event("CRIT", "controller", f'Upload failed: {e}')
        raise HTTPException(status_code=500, detail=f"Upload failed: {e}")

    add_event("UPLOAD", "controller", f'Uploaded "{file.filename}" → {result["file_id"][:8]}')
    return UploadResponse(file_id=result["file_id"])


@app.get("/download/{file_id}")
async def download(file_id: str):
    try:
        result = await download_file(file_id)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Download failed: {e}")

    filename = result["filename"] or file_id
    file_data = result["data"]
    file_hash = result.get("file_hash", "")
    add_event("DOWN", "controller", f'Downloaded "{filename}"')

    async def _stream():
        """Yield the reconstructed file in 256 KB chunks."""
        chunk_size = 256 * 1024
        for offset in range(0, len(file_data), chunk_size):
            yield file_data[offset : offset + chunk_size]

    return StreamingResponse(
        _stream(),
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-File-Hash": file_hash,
            "Content-Length": str(len(file_data)),
        },
    )


@app.get("/files", response_model=FileListResponse)
def list_files():
    """List all uploaded files with summary info."""
    file_ids = list_file_ids()
    files = []
    for fid in file_ids:
        m = load_manifest(fid)
        if m:
            files.append(FileInfo(
                file_id=fid,
                filename=m.get("filename"),
                original_size=m.get("original_size", 0),
                compressed_size=m.get("compressed_size", 0),
                file_hash=m.get("file_hash", ""),
                merkle_root=m.get("merkle_root", ""),
                total_chunks=m.get("total_chunks", 0),
                group_count=m.get("group_count", 0),
                K=m.get("K", 2),
                N=m.get("N", 0),
                created_at=m.get("created_at", ""),
            ))
    return FileListResponse(total=len(files), files=files)


@app.get("/files/{file_id}", response_model=FileInfo)
def file_info(file_id: str):
    """Get details for a single file."""
    m = load_manifest(file_id)
    if m is None:
        raise HTTPException(status_code=404, detail=f"File {file_id} not found")
    return FileInfo(
        file_id=file_id,
        filename=m.get("filename"),
        original_size=m.get("original_size", 0),
        compressed_size=m.get("compressed_size", 0),
        file_hash=m.get("file_hash", ""),
        merkle_root=m.get("merkle_root", ""),
        total_chunks=m.get("total_chunks", 0),
        group_count=m.get("group_count", 0),
        K=m.get("K", 2),
        N=m.get("N", 0),
        created_at=m.get("created_at", ""),
    )


@app.delete("/files/{file_id}")
def delete_file(file_id: str):
    """Delete a file's manifest (fragments remain on nodes)."""
    m = load_manifest(file_id)
    if m is None:
        raise HTTPException(status_code=404, detail=f"File {file_id} not found")
    delete_manifest(file_id)
    add_event("WARN", "controller", f'Deleted file {file_id[:8]}')
    return {"deleted": file_id}


# ── Events Endpoint ──────────────────────────────────────────────

@app.get("/events")
def list_events(limit: int = 100):
    """Return recent system events for the Terminal UI."""
    return {"events": get_events(limit)}


# ── Node Management Proxy ────────────────────────────────────────
# The browser cannot call node ports directly (CORS), so we proxy
# all node-level operations through the controller.


def _find_node(node_id: str) -> dict:
    """Look up a node by ID. Raises 404 if not found."""
    for n in registry.nodes:
        if n["node_id"] == node_id:
            return n
    raise HTTPException(status_code=404, detail=f"Node {node_id} not found")


@app.get("/nodes/{node_id}/health")
def proxy_node_health(node_id: str):
    node = _find_node(node_id)
    try:
        r = httpx.get(f"{node['url']}/health", timeout=10)
        r.raise_for_status()
        return r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Node unreachable: {e}")


@app.get("/nodes/{node_id}/stats")
def proxy_node_stats(node_id: str):
    node = _find_node(node_id)
    try:
        r = httpx.get(f"{node['url']}/stats", timeout=10)
        r.raise_for_status()
        return r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Node unreachable: {e}")


@app.get("/nodes/{node_id}/chunks")
def proxy_node_chunks(node_id: str):
    node = _find_node(node_id)
    try:
        r = httpx.get(f"{node['url']}/chunks", timeout=10)
        r.raise_for_status()
        return r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Node unreachable: {e}")


@app.delete("/nodes/{node_id}/chunks/{chunk_id}")
def proxy_delete_chunk(node_id: str, chunk_id: str):
    node = _find_node(node_id)
    try:
        r = httpx.delete(f"{node['url']}/chunks/{chunk_id}", timeout=10)
        r.raise_for_status()
        registry.invalidate_cache()
        return r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Node unreachable: {e}")


@app.delete("/nodes/{node_id}/purge")
def proxy_purge_node(node_id: str):
    node = _find_node(node_id)
    try:
        r = httpx.delete(f"{node['url']}/purge", timeout=30)
        r.raise_for_status()
        registry.invalidate_cache()
        add_event("WARN", node_id, f"Purged all fragments from {node_id}")
        return r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Node unreachable: {e}")


# ── Node Add / Remove ───────────────────────────────────────────


class AddNodeRequest(BaseModel):
    node_id: str
    url: str


# Track dynamically spawned node processes so we can kill them on remove
_spawned_processes: dict[str, subprocess.Popen] = {}


@app.post("/nodes")
def add_node(req: AddNodeRequest):
    """Dynamically add a node to the cluster — spawns a real uvicorn process."""
    for n in registry.nodes:
        if n["node_id"] == req.node_id:
            raise HTTPException(status_code=409, detail=f"Node {req.node_id} already exists")

    # Parse port from the URL (e.g. http://localhost:8006 → 8006)
    parsed = urlparse(req.url)
    port = parsed.port
    if not port:
        raise HTTPException(status_code=400, detail="URL must include a port (e.g. http://localhost:8006)")

    # Build storage directory
    storage_dir = pathlib.Path("storage") / req.node_id
    storage_dir.mkdir(parents=True, exist_ok=True)

    # Spawn a new uvicorn process with the correct env vars
    env = os.environ.copy()
    env["NODE_ID"] = req.node_id
    env["STORAGE_PATH"] = str(storage_dir)
    env["BASE_LATENCY_MS"] = "50"
    env["MAX_STORAGE_MB"] = "500"

    # Use the same Python interpreter that runs the controller
    python_exe = sys.executable
    proc = subprocess.Popen(
        [python_exe, "-m", "uvicorn", "nodes.main:app", "--port", str(port)],
        env=env,
        cwd=str(pathlib.Path(__file__).resolve().parent.parent),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    _spawned_processes[req.node_id] = proc

    # Wait for the node to become healthy (up to 5 seconds)
    health_url = f"{req.url.rstrip('/')}/health"
    healthy = False
    for _ in range(10):
        time.sleep(0.5)
        try:
            r = httpx.get(health_url, timeout=1.0)
            if r.status_code == 200:
                healthy = True
                break
        except Exception:
            pass

    if not healthy:
        # Process started but not responding — kill it and report failure
        proc.kill()
        _spawned_processes.pop(req.node_id, None)
        raise HTTPException(status_code=503, detail=f"Node process started but failed health check at {health_url}")

    registry.nodes.append({"node_id": req.node_id, "url": req.url})
    registry.invalidate_cache()
    add_event("INFO", "controller", f"Added node {req.node_id} ({req.url}) — process spawned on port {port}")
    return {"added": req.node_id, "port": port, "healthy": True}


@app.delete("/nodes/{node_id}")
def remove_node(node_id: str):
    """Permanently remove a node from the cluster (simulates node loss)."""
    idx = None
    for i, n in enumerate(registry.nodes):
        if n["node_id"] == node_id:
            idx = i
            break
    if idx is None:
        raise HTTPException(status_code=404, detail=f"Node {node_id} not found")
    removed = registry.nodes.pop(idx)
    registry.invalidate_cache()

    # Kill the spawned process if this was a dynamically added node
    proc = _spawned_processes.pop(node_id, None)
    if proc and proc.poll() is None:
        proc.kill()
        proc.wait(timeout=5)
        add_event("CRIT", "controller", f"Removed node {node_id} — process killed, fragments LOST")
    else:
        add_event("CRIT", "controller", f"Removed node {node_id} — fragments on that node are LOST")

    return {"removed": node_id, "url": removed["url"]}


# ── Verbose Upload / Download (pipeline lifecycle) ───────────────


@app.post("/upload-verbose")
async def upload_verbose(file: UploadFile = File(...)):
    """Upload with detailed pipeline stage telemetry."""
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Empty file")
    try:
        result = upload_file_verbose(file_bytes, filename=file.filename)
    except ValueError as e:
        add_event("CRIT", "controller", f'Upload failed: {e}')
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        add_event("CRIT", "controller", f'Upload failed: {e}')
        raise HTTPException(status_code=500, detail=f"Upload failed: {e}")

    add_event("UPLOAD", "controller", f'Uploaded "{file.filename}" → {result["file_id"][:8]}')
    return result


@app.get("/download-verbose/{file_id}")
async def download_verbose(file_id: str):
    """Download with detailed pipeline stage telemetry (returns JSON, not file)."""
    try:
        result = await download_file_verbose(file_id)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Download failed: {e}")

    add_event("DOWN", "controller", f'Downloaded "{result["filename"]}"')
    # Return the stages but NOT the binary data
    return {
        "file_id": file_id,
        "filename": result["filename"],
        "size": result["size"],
        "file_hash": result["file_hash"],
        "stages": result["stages"],
    }


# ── Static UI Serving ────────────────────────────────────────────
# Must be mounted LAST so API routes take priority.

_ui_dir = pathlib.Path(__file__).resolve().parent.parent / "ui"
if _ui_dir.is_dir():
    app.mount("/", StaticFiles(directory=str(_ui_dir), html=True), name="ui")