from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.responses import StreamingResponse
from .node_registry import registry
from .models import ClusterStatus, NodeStatus, UploadResponse
from .metadata import init_db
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