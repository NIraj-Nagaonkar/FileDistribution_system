#!/usr/bin/env bash
# Stop all geeksFile cluster processes.

echo "Stopping geeksFile cluster..."

for port in 8001 8002 8003 8004 9000; do
    pid=$(lsof -ti :$port 2>/dev/null)
    if [ -n "$pid" ]; then
        kill -9 $pid 2>/dev/null
        echo "  - Killed process on port $port (PID $pid)"
    fi
done

echo "Done."
