#!/usr/bin/env bash
# ─────────────────────────────────────────────────────
# geeksFile — Render.com start script
# Starts 4 storage nodes in the background, then runs
# the controller as the foreground process on $PORT.
# ─────────────────────────────────────────────────────
set -e

# Render sets PORT for the web service (default 10000)
CONTROLLER_PORT="${PORT:-10000}"

# Create storage directories
mkdir -p storage/node_1 storage/node_2 storage/node_3 storage/node_4 storage/controller

echo "▸ Starting storage nodes..."

# Node 1
NODE_ID=node_1 STORAGE_PATH=storage/node_1 BASE_LATENCY_MS=0 MAX_STORAGE_MB=500 \
  python -m uvicorn nodes.main:app --host 0.0.0.0 --port 8001 &

# Node 2
NODE_ID=node_2 STORAGE_PATH=storage/node_2 BASE_LATENCY_MS=0 MAX_STORAGE_MB=500 \
  python -m uvicorn nodes.main:app --host 0.0.0.0 --port 8002 &

# Node 3
NODE_ID=node_3 STORAGE_PATH=storage/node_3 BASE_LATENCY_MS=0 MAX_STORAGE_MB=500 \
  python -m uvicorn nodes.main:app --host 0.0.0.0 --port 8003 &

# Node 4
NODE_ID=node_4 STORAGE_PATH=storage/node_4 BASE_LATENCY_MS=0 MAX_STORAGE_MB=500 \
  python -m uvicorn nodes.main:app --host 0.0.0.0 --port 8004 &

# Give nodes a moment to boot
sleep 2

echo "▸ Starting controller on port $CONTROLLER_PORT..."

# Controller runs in the foreground so Render can monitor it
NODES="node_1=http://localhost:8001,node_2=http://localhost:8002,node_3=http://localhost:8003,node_4=http://localhost:8004" \
  exec python -m uvicorn controller.main:app --host 0.0.0.0 --port "$CONTROLLER_PORT"
