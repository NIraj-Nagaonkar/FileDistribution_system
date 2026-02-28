"""FS-Lite Ground Controller — REST API for distributed file operations.

Provides endpoints for:
  - Cluster status monitoring
  - File upload (multi-stage pipeline: compress → chunk → EC → encrypt → distribute)
  - File download (async parallel fetch with streaming response)
  - File management (list, info, delete)

The controller orchestrates all communication with storage nodes and
maintains a SQLite manifest database with file metadata.
"""

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.responses import StreamingResponse
from .node_registry import registry
from .models import ClusterStatus, NodeStatus, UploadResponse, FileInfo, FileListResponse
from .metadata import init_db, load_manifest, list_file_ids, delete_manifest
from .services.file_service import upload_file, download_file

app = FastAPI(title="Ground Controller")


@app.on_event("startup")
def on_startup():
    init_db()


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
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upload failed: {e}")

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
    return {"deleted": file_id}