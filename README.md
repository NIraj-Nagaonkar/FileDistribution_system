# geeksFile — Distributed File System

A lightweight distributed file system with erasure coding, encryption, and intelligent placement.

## Features

- **Adaptive Erasure Coding**: K=2 Reed-Solomon with dynamic N based on cluster size
- **AES-256-GCM Encryption**: Per-file keys with unique nonces per fragment
- **CRUSH-Lite Placement**: Hash-weighted, node-diverse fragment distribution
- **Merkle Tree Verification**: SHA-256 tree for tamper detection
- **LZ4 Compression**: Fast compression before chunking
- **Async Parallel Fetch**: `asyncio.gather()` for concurrent downloads
- **Streaming Response**: 256 KB chunked transfer for efficient delivery
- **Fragment LRU Cache**: 512-item in-memory cache for hot fragments
- **Web UI**: Preact SPA with Dashboard (force-directed graph) and Playground (interactive terminal)
- **CLI**: Rich terminal interface with 6 commands
- **Dynamic Nodes**: Add/remove storage nodes at runtime (spawns real processes)

## Architecture

```
┌───────────────────────┐
│   Web UI (Preact SPA) │  ← Dashboard + Playground
│   :9000 (static)      │
└───────────┬───────────┘
            │
┌───────────▼───────────┐
│   Ground Controller   │  ← FastAPI (REST API + orchestration)
│   :9000               │
└───────────┬───────────┘
            │
  ┌─────────┼─────────┐
  │         │         │
┌─▼──┐   ┌─▼──┐   ┌──▼─┐   ┌────┐
│ N1 │   │ N2 │   │ N3 │   │ N4 │   ← Storage Nodes (FastAPI)
│8001│   │8002│   │8003│   │8004│      + dynamically added nodes
└────┘   └────┘   └────┘   └────┘
```

## Upload Pipeline

```
File bytes
  → LZ4 compress
  → Split into 256 KB chunks
  → SHA-256 CID per chunk
  → Reed-Solomon encode (K=2, N=adaptive)
  → AES-256-GCM encrypt each fragment
  → CRUSH-Lite placement (node-diverse: N distinct nodes/group)
  → ThreadPoolExecutor parallel distribution
  → SHA-256 Merkle tree
  → SQLite manifest persistence
```

## Download Pipeline

```
File ID
  → Load manifest from SQLite
  → Check fragment LRU cache
  → asyncio.gather() parallel fetch (K fragments per group)
  → AES-256-GCM decrypt
  → Reed-Solomon decode
  → Reassemble chunks
  → LZ4 decompress
  → Merkle tree verification
  → StreamingResponse (256 KB chunks)
```

## Quick Start

### 1. Install Dependencies

```powershell
uv sync
```

### 2. Start the Cluster

```powershell
.\start.ps1
```

This starts 4 storage nodes (ports 8001–8004) and the controller (port 9000) as background processes. Logs are written to `logs/`.

### 3. Open the Web UI

Navigate to [http://localhost:9000](http://localhost:9000) — enter any identifier to access the console.

- **Dashboard**: Force-directed cluster graph, upload zone, file management
- **Playground**: Interactive terminal with full pipeline lifecycle telemetry

### 4. Use the CLI

```powershell
uv run python -m cli status       # Cluster health
uv run python -m cli upload FILE  # Upload a file
uv run python -m cli ls           # List files
uv run python -m cli info ID      # File details
uv run python -m cli download ID -o out.bin  # Download
uv run python -m cli delete ID --force       # Delete
```

### 5. Stop the Cluster

```powershell
.\cleanup.ps1
```

## REST API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/cluster` | GET | Cluster status (nodes, health) |
| `/upload` | POST | Upload file (multipart/form-data) |
| `/upload-verbose` | POST | Upload with pipeline stage telemetry |
| `/download/{file_id}` | GET | Download file (streaming) |
| `/download-verbose/{file_id}` | GET | Download with stage telemetry (JSON) |
| `/files` | GET | List all files |
| `/files/{file_id}` | GET | File metadata |
| `/files/{file_id}` | DELETE | Delete file manifest |
| `/nodes` | POST | Add a node (spawns process) |
| `/nodes/{node_id}` | DELETE | Remove a node (kills process) |
| `/nodes/{node_id}/health` | GET | Proxy node health check |
| `/nodes/{node_id}/stats` | GET | Proxy node stats |
| `/nodes/{node_id}/chunks` | GET | List fragments on node |
| `/nodes/{node_id}/chunks/{chunk_id}` | DELETE | Delete fragment |
| `/nodes/{node_id}/purge` | DELETE | Purge all fragments on node |
| `/events` | GET | System event feed |

## Configuration

### Controller

| Variable | Description | Example |
|----------|-------------|---------|
| `NODES` | Comma-separated `id=url` pairs | `node_1=http://localhost:8001,...` |

### Storage Nodes

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ID` | `node_default` | Unique node identifier |
| `STORAGE_PATH` | `storage/{NODE_ID}` | Fragment storage directory |
| `BASE_LATENCY_MS` | `50` | Simulated network latency (ms) |
| `MAX_STORAGE_MB` | `500` | Storage capacity limit (MB) |

### CLI

| Variable | Default | Description |
|----------|---------|-------------|
| `FSLITE_URL` | `http://localhost:9000` | Controller URL |

## Project Structure

```
.
├── cli/                        # CLI (typer + rich)
│   ├── __init__.py
│   ├── __main__.py
│   └── commands.py
├── controller/                 # Ground Controller
│   ├── services/
│   │   └── file_service.py      # Upload/download pipelines
│   ├── chunking.py              # 256 KB chunking + CIDs
│   ├── compression.py           # LZ4 compression
│   ├── config.py                # NODES env parser
│   ├── crush.py                 # CRUSH-Lite placement
│   ├── encryption.py            # AES-256-GCM
│   ├── erasure_encoding.py      # Reed-Solomon K=2
│   ├── events.py                # In-memory event log
│   ├── fragment_cache.py        # LRU cache (512 items)
│   ├── main.py                  # FastAPI app + REST endpoints
│   ├── merkle.py                # SHA-256 Merkle trees
│   ├── metadata.py              # SQLite manifest DB
│   ├── models.py                # Pydantic schemas
│   └── node_registry.py         # Cluster health checks
├── nodes/                      # Storage Node service
│   ├── config.py                # Node env config
│   ├── main.py                  # FastAPI app
│   ├── models.py                # Pydantic schemas
│   └── storage.py               # Filesystem storage
├── ui/                         # Web UI (Preact + htm + signals)
│   ├── index.html               # SPA entry point
│   └── static/
│       ├── css/                 # Theme, layout, view styles
│       └── js/
│           ├── api/             # HTTP client + mock layer
│           ├── components/      # Navbar, StatusBar, ThemeToggle
│           ├── lib/             # Router, signals, auth, utils
│           └── views/           # Dashboard, Playground, Hero, etc.
├── docs/                       # Documentation
├── logs/                       # Runtime logs (gitignored)
├── storage/                    # Runtime data (gitignored)
├── start.ps1                   # Start cluster (background)
├── cleanup.ps1                 # Stop cluster + clean state
├── pyproject.toml
└── README.md
```

## Technical Details

### Erasure Coding

- **K = 2** data shards, **N = adaptive** (4–6) total shards
- Reed-Solomon over GF(2^8) via zfec
- Can reconstruct from any K of N fragments per group
- Node-diverse placement ensures each fragment lands on a distinct node

### Encryption

- AES-256-GCM authenticated encryption
- 256-bit random key per file (stored in manifest)
- 96-bit random nonce per fragment (prepended to ciphertext)
- Format: `nonce(12 B) || ciphertext || tag(16 B)`

### CRUSH-Lite Placement

```
score(fragment, node) = hash(fragment_key || node_id) × node_weight
node_weight = available_mb / (1 + latency_factor)
```

Group-level selection: all N fragments in a group are placed on N distinct nodes, ensuring fault tolerance matches RS redundancy.

### Merkle Tree Verification

- Binary SHA-256 tree from ordered chunk CIDs
- Root hash stored in manifest; verified on download
- Detects corruption, tampering, or incorrect chunk ordering

## Dependencies

| Package | Purpose |
|---------|---------|
| fastapi | REST API framework |
| uvicorn | ASGI server |
| httpx | Async HTTP client |
| pydantic | Data validation |
| sqlalchemy | ORM for manifest DB |
| lz4 | Fast compression |
| zfec | Reed-Solomon erasure coding |
| pycryptodome | AES-256-GCM encryption |
| typer | CLI framework |
| rich | Terminal UI |

## License

MIT
