#!/usr/bin/env bash
# Start the FS-Lite cluster (controller + 4 nodes) on Linux.
# All processes run in the background. Logs go to logs/.

set -e
cd "$(dirname "$0")"

mkdir -p logs storage/node_1 storage/node_2 storage/node_3 storage/node_4 storage/controller

PYTHON=".venv/bin/python"

if [ ! -f "$PYTHON" ]; then
    echo "Virtual environment not found. Running 'uv sync'..."
    uv sync
fi

echo ""
echo "====================================="
echo "  geeksFile Cluster Startup"
echo "====================================="
echo ""

# Start storage nodes
declare -A NODES=(
    ["node_1"]="8001:30"
    ["node_2"]="8002:50"
    ["node_3"]="8003:70"
    ["node_4"]="8004:40"
)

for node_id in node_1 node_2 node_3 node_4; do
    IFS=: read -r port latency <<< "${NODES[$node_id]}"

    NODE_ID="$node_id" \
    STORAGE_PATH="storage/$node_id" \
    BASE_LATENCY_MS="$latency" \
    MAX_STORAGE_MB="500" \
    nohup "$PYTHON" -m uvicorn nodes.main:app --host 0.0.0.0 --port "$port" \
        > "logs/${node_id}.log" 2> "logs/${node_id}.err.log" &

    echo "  + Started $node_id on port $port (PID $!)"
    sleep 0.3
done

echo ""
echo "Waiting for nodes..."
sleep 2

# Start controller
NODES="node_1=http://localhost:8001,node_2=http://localhost:8002,node_3=http://localhost:8003,node_4=http://localhost:8004" \
nohup "$PYTHON" -m uvicorn controller.main:app --host 0.0.0.0 --port 9000 \
    > "logs/controller.log" 2> "logs/controller.err.log" &

echo "  + Started controller on port 9000 (PID $!)"
echo ""
echo "====================================="
echo "  Cluster Started!"
echo "====================================="
echo ""
echo "  UI:         http://localhost:9000"
echo "  Logs:       logs/"
echo "  Stop:       ./stop.sh"
echo ""
