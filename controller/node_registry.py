"""Node registry and health checker for FS-Lite controller.

Maintains a cached view of cluster topology with 5-second TTL.
Performs parallel health checks against all configured nodes via
ThreadPoolExecutor to minimize latency.
"""

import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List

import requests

from .config import config

# TTL for cached cluster status (seconds)
_CACHE_TTL = 5.0


class NodeRegistry:
    def __init__(self):
        self.nodes = config.nodes
        self._cache: List[dict] | None = None
        self._cache_ts: float = 0.0

    def check_health(self, node: dict) -> dict:
        try:
            response = requests.get(f"{node['url']}/health", timeout=5)
            response.raise_for_status()
            data = response.json()

            return {
                "node_id": node["node_id"],
                "url": node["url"],
                "status": "online",
                "storage_used_mb": data.get("storage_used_mb"),
                "max_storage_mb": data.get("max_storage_mb"),
                "base_latency_ms": data.get("base_latency_ms"),
                "fragment_count": data.get("fragment_count", 0),
            }

        except Exception:
            return {
                "node_id": node["node_id"],
                "url": node["url"],
                "status": "offline",
                "storage_used_mb": None,
                "max_storage_mb": None,
                "base_latency_ms": None,
                "fragment_count": 0,
            }

    def get_cluster_status(self, force: bool = False) -> List[dict]:
        """Parallel health check with TTL cache."""
        now = time.monotonic()
        if not force and self._cache is not None and (now - self._cache_ts) < _CACHE_TTL:
            return self._cache

        with ThreadPoolExecutor(max_workers=len(self.nodes) or 1) as pool:
            futures = {pool.submit(self.check_health, n): n for n in self.nodes}
            results = []
            for fut in as_completed(futures):
                results.append(fut.result())

        # Preserve original node order
        order = {n["node_id"]: i for i, n in enumerate(self.nodes)}
        results.sort(key=lambda r: order.get(r["node_id"], 0))

        self._cache = results
        self._cache_ts = now
        return results

    def invalidate_cache(self) -> None:
        self._cache = None
        self._cache_ts = 0.0


registry = NodeRegistry()