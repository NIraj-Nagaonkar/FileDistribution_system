# FS-Lite — Distributed File System

A lightweight distributed file system with erasure coding, encryption, and intelligent placement for the COSMEON hackathon.

## Features

- **Adaptive Erasure Coding**: K=2 Reed-Solomon with dynamic N based on cluster size
- **AES-256-GCM Encryption**: Per-file keys with unique nonces per fragment
- **CRUSH-Lite Placement**: Hash-weighted deterministic fragment distribution
- **Merkle Tree Verification**: SHA-256 tree for tamper detection
- **LZ4 Compression**: Fast compression before chunking
- **Async Parallel Fetch**: `asyncio.gather()` for concurrent downloads
- **Streaming Response**: 256 KB chunked transfer for efficient delivery
- **Fragment LRU Cache**: 512-item in-memory cache for hot fragments
- **CLI/TUI**: Rich terminal interface with 6 commands

## Architecture

```
┌─────────────┐
│  CLI/TUI    │  ← typer + rich (status, upload, download, ls, info, delete)
└──────┬──────┘
       │
┌──────▼──────────────┐
│  Ground Controller  │  ← FastAPI (REST API + orchestration)
│  (Port 9000)        │
└──────┬──────────────┘
       │
       ├──────────────────────────────────┐
       │                                  │
┌──────▼────────┐                 ┌──────▼────────┐
│  Node 1:8001  │  ←─────────────→│  Node 2:8002  │
│  (Storage)    │                 │  (Storage)    │
└───────────────┘                 └───────────────┘
       │                                  │
┌──────▼────────┐                 ┌──────▼────────┐
│  Node 3:8003  │                 │  Node 4:8004  │
│  (Storage)    │                 │  (Storage)    │
└───────────────┘                 └───────────────┘
```

## Upload Pipeline

```
File bytes
  ↓ LZ4 compress (level 0, fast)
  ↓ Split into 256 KB chunks
  ↓ SHA-256 CID per chunk
  ↓ Reed-Solomon encode (K=2, N=4-6)
  ↓ AES-256-GCM encrypt each fragment
  ↓ CRUSH-Lite placement (health-weighted)
  ↓ ThreadPoolExecutor parallel distribution
  ↓ Build SHA-256 Merkle tree
  ↓ SQLite manifest persistence
```

## Download Pipeline

```
File ID
  ↓ Load manifest from SQLite
  ↓ Check fragment LRU cache
  ↓ asyncio.gather() parallel fetch (K fragments per group)
  ↓ AES-256-GCM decrypt
  ↓ Reed-Solomon decode
  ↓ Reassemble chunks
  ↓ LZ4 decompress
  ↓ Merkle tree verification
  ↓ StreamingResponse (256 KB chunks)
```

## Quick Start

### 1. Install Dependencies

```powershell
# Using uv package manager
uv sync
```

### 2. Start Storage Nodes

```powershell
# Terminal 1 - Node 1
$env:NODE_ID="node_1"; $env:STORAGE_PATH="storage/node_1"; $env:BASE_LATENCY_MS="30"; $env:MAX_STORAGE_MB="500"
uv run uvicorn nodes.main:app --port 8001

# Terminal 2 - Node 2
$env:NODE_ID="node_2"; $env:STORAGE_PATH="storage/node_2"; $env:BASE_LATENCY_MS="50"; $env:MAX_STORAGE_MB="500"
uv run uvicorn nodes.main:app --port 8002

# Terminal 3 - Node 3
$env:NODE_ID="node_3"; $env:STORAGE_PATH="storage/node_3"; $env:BASE_LATENCY_MS="70"; $env:MAX_STORAGE_MB="500"
uv run uvicorn nodes.main:app --port 8003

# Terminal 4 - Node 4
$env:NODE_ID="node_4"; $env:STORAGE_PATH="storage/node_4"; $env:BASE_LATENCY_MS="40"; $env:MAX_STORAGE_MB="500"
uv run uvicorn nodes.main:app --port 8004
```

### 3. Start Controller

```powershell
# Terminal 5 - Controller
$env:NODES="node_1=http://localhost:8001,node_2=http://localhost:8002,node_3=http://localhost:8003,node_4=http://localhost:8004"
uv run uvicorn controller.main:app --port 9000
```

### 4. Use CLI

```powershell
# Check cluster status
uv run python -m cli status

# Upload a file
uv run python -m cli upload myfile.txt

# List all files
uv run python -m cli ls

# Get file details
uv run python -m cli info <file-id>

# Download a file
uv run python -m cli download <file-id> -o output.txt

# Delete a file
uv run python -m cli delete <file-id> --force
```

## REST API

### Cluster Status
```
GET /cluster
```

### Upload File
```
POST /upload
Content-Type: multipart/form-data
Body: file=<binary>
```

### Download File
```
GET /download/{file_id}
Response: StreamingResponse (application/octet-stream)
```

### List Files
```
GET /files
```

### File Info
```
GET /files/{file_id}
```

### Delete File
```
DELETE /files/{file_id}
```

## Configuration

### Controller Environment Variables

- `NODES` — Comma-separated `node_id=url` pairs
  ```
  node_1=http://localhost:8001,node_2=http://localhost:8002,...
  ```

### Node Environment Variables

- `NODE_ID` — Unique node identifier (e.g., `node_1`)
- `STORAGE_PATH` — Local directory for fragments (default: `storage/{NODE_ID}`)
- `BASE_LATENCY_MS` — Simulated network latency in milliseconds (default: `50`)
- `MAX_STORAGE_MB` — Storage capacity limit in megabytes (default: `500`)

### CLI Environment Variables

- `FSLITE_URL` — Controller URL (default: `http://localhost:9000`)

## Project Structure

```
.
├── cli/                    # CLI/TUI commands (typer + rich)
│   ├── __init__.py
│   ├── __main__.py
│   └── commands.py
├── controller/             # Ground controller (orchestration)
│   ├── services/
│   │   └── file_service.py  # Upload/download pipelines
│   ├── chunking.py          # 256 KB chunking + CIDs
│   ├── compression.py       # LZ4 compression
│   ├── config.py            # NODES env parser
│   ├── crush.py             # CRUSH-Lite placement
│   ├── encryption.py        # AES-256-GCM
│   ├── erasure_encoding.py  # Reed-Solomon K=2
│   ├── fragment_cache.py    # LRU cache (512 items)
│   ├── main.py              # FastAPI app
│   ├── merkle.py            # SHA-256 Merkle trees
│   ├── metadata.py          # SQLite manifest DB
│   ├── models.py            # Pydantic schemas
│   └── node_registry.py     # Cluster health checks
├── nodes/                  # Storage node service
│   ├── config.py            # Node env config
│   ├── main.py              # FastAPI app
│   ├── models.py            # Pydantic schemas
│   └── storage.py           # Filesystem storage
├── docs/                   # Documentation
│   └── cli.md               # CLI reference
├── storage/                # Runtime data (gitignored)
│   ├── controller/          # Manifest DB
│   └── node_N/              # Fragment storage
├── .gitignore
├── pyproject.toml
├── README.md
└── uv.lock
```

## Dependencies

- **fastapi** — REST API framework
- **uvicorn** — ASGI server
- **httpx** — Async HTTP client (download pipeline)
- **pydantic** — Data validation
- **sqlalchemy** — ORM for manifest DB
- **lz4** — Fast compression
- **zfec** — Reed-Solomon erasure coding
- **pycryptodome** — AES-256-GCM encryption
- **typer** — CLI framework
- **rich** — Terminal UI (panels, tables, trees, progress)
- **requests** — Synchronous HTTP client (upload)

## Erasure Coding

- **K = 2** (data shards) — Fixed, do not change without pipeline redesign
- **N = 4-6** (total shards) — Adaptive based on online node count
- **Resilience**: Can lose up to N-K nodes per EC group without data loss
- **Algorithm**: Reed-Solomon over GF(2^8) via zfec

Example with N=4:
- 2 data fragments + 2 parity fragments
- Can reconstruct from any 2 of 4 fragments
- Survives loss of 2 nodes per group

## Encryption

- **Algorithm**: AES-256-GCM (authenticated encryption)
- **Key**: 256-bit random key per file (stored in manifest)
- **Nonce**: 96-bit random nonce per fragment (prepended to ciphertext)
- **Tag**: 128-bit authentication tag (appended to ciphertext)
- **Format**: `nonce(12 B) || ciphertext || tag(16 B)`

## CRUSH-Lite Placement

Deterministic, health-weighted placement algorithm:

```python
score(fragment, node) = hash(fragment_key || node_id) × node_weight

node_weight = available_mb / (1 + latency_factor)
```

Fragments flow to nodes with:
- **More free space** (higher available_mb)
- **Lower latency** (lower latency_ms)
- **Online status** (weight ≈ 0 for offline nodes)

No central lookup table needed — placement is recomputable from cluster state.

## Merkle Tree Verification

- Binary SHA-256 tree from ordered chunk CIDs
- Odd leaf count → last leaf duplicated (standard padding)
- Root hash stored in manifest
- Download verifies reconstructed file against root
- Detects corruption, tampering, or incorrect chunk ordering

## Performance

- **Upload**: ThreadPoolExecutor for parallel fragment distribution
- **Download**: `asyncio.gather()` for concurrent fragment fetch (early-exit at K per group)
- **Caching**: LRU cache avoids redundant node fetches for hot files
- **Streaming**: 256 KB chunked response for efficient memory usage

## CLI Commands

| Command | Description |
|---------|-------------|
| `status` | Show cluster health with node tree |
| `upload <file>` | Upload file with progress bar |
| `download <id> -o <file>` | Download file with hash verification |
| `ls` | List all files in table view |
| `info <id>` | Show detailed file metadata tree |
| `delete <id> --force` | Delete file manifest |

See [docs/cli.md](docs/cli.md) for full reference.

## License

MIT

## Hackathon

Built for COSMEON 2026 hackathon — demonstrating distributed file storage with modern Python async patterns, cryptographic integrity, and intelligent placement algorithms.
