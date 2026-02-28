# FS-Lite CLI Reference

**Terminal interface for the FS-Lite distributed file system.**

```
uv run python -m cli <command> [options]
```

---

## Global Options

| Option | Short | Description |
|---|---|---|
| `--base-url` | `-u` | Controller URL (default: `http://localhost:9000`) |

You can also set `FSLITE_URL` environment variable instead of passing `--base-url` every time.

---

## Commands

### `status` — Cluster Health

Show cluster health, node connectivity, storage usage, and latency.

```
uv run python -m cli status
```

**Example output:**
```
╭─── FS-Lite Cluster — HEALTHY ────────────────────────╮
│                                                       │
│  🛰️  Orbital Nodes                                    │
│  ├── ● node_1  localhost:8001  Storage: 2.3/500 MB    │
│  ├── ● node_2  localhost:8002  Storage: 1.8/500 MB    │
│  ├── ● node_3  localhost:8003  Storage: 2.1/500 MB    │
│  └── ● node_4  localhost:8004  Storage: 1.5/500 MB    │
│                                                       │
╰───────────────────── http://localhost:9000 ────────────╯
```

---

### `upload` — Upload a File

Upload a local file to the distributed cluster.

```
uv run python -m cli upload <file_path>
```

**Arguments:**

| Argument | Description |
|---|---|
| `file_path` | Path to the file to upload (must exist) |

**Example:**
```
uv run python -m cli upload ./data/report.pdf
```

**Output:**
```
╭── Upload Complete ────────────────────────────────────╮
│                                                       │
│  ✓ File uploaded successfully                         │
│                                                       │
│    File ID:  a1b2c3d4-e5f6-7890-abcd-ef1234567890    │
│    Name:     report.pdf                               │
│    Size:     2.3 MB                                   │
│                                                       │
│    Download:  python -m cli download a1b2c3d4-...     │
│                                                       │
╰───────────────────────────────────────────────────────╯
```

**What happens under the hood:**

1. File is read and sent to the controller's `POST /upload`
2. Controller compresses (LZ4), chunks (256 KB), generates CIDs (SHA-256)
3. Chunks are erasure-coded (K=2, N=node_count) via Reed-Solomon
4. Each fragment is encrypted (AES-256-GCM) and placed via CRUSH-Lite
5. Merkle tree is built from chunk CIDs; manifest is persisted

---

### `download` — Download a File

Download a previously uploaded file by its ID.

```
uv run python -m cli download <file_id> [--output <path>]
```

**Arguments:**

| Argument | Description |
|---|---|
| `file_id` | File UUID (full, partial, or row # from `ls`) |

**Options:**

| Option | Short | Description |
|---|---|---|
| `--output` | `-o` | Output file path (default: original filename) |

**File ID Resolution:**
- **Full UUID**: `478b1049-383f-49ed-ab7c-d1550b34ed92`
- **Partial ID**: `478b1049` (must be unique)
- **Row number**: `1` (from `ls` command output)

**Examples:**
```
# Using row number from ls
uv run python -m cli download 1

# Using partial ID
uv run python -m cli download 478b1049

# Using full UUID
uv run python -m cli download 478b1049-383f-49ed-ab7c-d1550b34ed92

# With custom output path
uv run python -m cli download 1 -o ./restored/report.pdf
```

**Output:**
```
╭── Download Complete ──────────────────────────────────╮
│                                                       │
│  ✓ File downloaded successfully                       │
│                                                       │
│    Saved to:  report.pdf                              │
│    Size:      2.3 MB                                  │
│    SHA-256:   a1b2c3d4e5f6...                         │
│                                                       │
╰───────────────────────────────────────────────────────╯
```

If the file already exists, you'll be prompted to confirm overwrite.

---

### `ls` — List Files

List all files currently stored in the cluster.

```
uv run python -m cli ls
```

**Output:**
```
                         FS-Lite — Files
 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   #   ID         Name          Size   Chunks  EC
 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   1   478b1049   README.md    10.1 KB    1    K=2/N=4
   2   e5f6a7b8   image.png     845 KB    4    K=2/N=4
 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  2 file(s) total
  Tip: Use row # or partial ID with info/download/delete commands
```

**Note:** The ID column shows only the first 8 characters. Use the row number (#) or partial ID for other commands.

---

### `info` — File Details

Show detailed metadata for a specific file.

```
uv run python -m cli info <file_id>
```

**Arguments:**

| Argument | Description |
|---|---|
| `file_id` | File UUID (full, partial, or row # from `ls`) |

**Examples:**
```
# Using row number
uv run python -m cli info 1

# Using partial ID
uv run python -m cli info 478b1049

# Using full UUID
uv run python -m cli info 478b1049-383f-49ed-ab7c-d1550b34ed92
```

**Output:****
```
╭── File Details ───────────────────────────────────────╮
│                                                       │
│  📄 report.pdf                                        │
│  ├── File ID:     a1b2c3d4-e5f6-7890-abcd-ef12345... │
│  ├── Size:        2.3 MB  →  1.1 MB  (47.8%)         │
│  ├── SHA-256:     a1b2c3d4e5f67890abcdef123456789...  │
│  ├── Merkle Root: f0e1d2c3b4a596877869...             │
│  ├── Erasure Coding                                   │
│  │   ├── K = 2  (data shards per group)               │
│  │   ├── N = 4  (total fragments per group)           │
│  │   ├── Groups: 3                                    │
│  │   └── Chunks: 5                                    │
│  └── Created:     2026-03-01 14:30:22                 │
│                                                       │
╰───────────────────────────────────────────────────────╯
```

---

### `delete` — Delete a File

Delete a file's manifest from the cluster.

```
uv run python -m cli delete <file_id> [--force]
```

**Arguments:**

| Argument | Description |
|---|---|
| `file_id` | File UUID (full, partial, or row # from `ls`) |

**Options:**

| Option | Short | Description |
|---|---|---|
| `--force` | `-f` | Skip confirmation prompt |

**Examples:**
```
# Delete with confirmation (using row number)
uv run python -m cli delete 1

# Force delete without confirmation (using partial ID)
uv run python -m cli delete 478b1049 --force

# Using full UUID
uv run python -m cli delete 478b1049-383f-49ed-ab7c-d1550b34ed92 -f
```

**Output:**
```
Delete file 1? [y/N]: y
✓ Deleted file 478b1049-383f-49ed-ab7c-d1550b34ed92
```

> **Note:** This deletes only the manifest. Fragment data may still exist on nodes.

---

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `FSLITE_URL` | Base URL of the controller | `http://localhost:9000` |

---

## Quick Start

```bash
# 1. Start nodes (in separate terminals)
NODE_ID=node_1 STORAGE_PATH=storage/node_1 uv run uvicorn nodes.main:app --port 8001
NODE_ID=node_2 STORAGE_PATH=storage/node_2 uv run uvicorn nodes.main:app --port 8002

# 2. Start controller
NODES="node_1=http://localhost:8001,node_2=http://localhost:8002" \
  uv run uvicorn controller.main:app --port 9000

# 3. Use the CLI
uv run python -m cli status                     # check cluster
uv run python -m cli upload ./myfile.pdf         # upload
uv run python -m cli ls                          # list files
uv run python -m cli info <file_id>              # details
uv run python -m cli download <file_id>          # download
uv run python -m cli delete <file_id> --force    # delete
```
