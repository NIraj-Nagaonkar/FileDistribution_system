import requests
from typing import List
from .config import config

class NodeRegistry:
    def __init__(self):
        self.nodes = config.nodes

    def check_health(self, node: dict) -> dict:
        try:
            response = requests.get(f"{node['url']}/health", timeout=2)
            response.raise_for_status()
            data = response.json()

            return {
                "node_id": node["node_id"],
                "url": node["url"],
                "status": "online",
                "storage_used_mb": data.get("storage_used_mb"),
                "max_storage_mb": data.get("max_storage_mb"),
                "base_latency_ms": data.get("base_latency_ms"),
            }

        except Exception:
            return {
                "node_id": node["node_id"],
                "url": node["url"],
                "status": "offline",
                "storage_used_mb": None,
                "max_storage_mb": None,
                "base_latency_ms": None,
            }

    def get_cluster_status(self) -> List[dict]:
        results = []
        for node in self.nodes:
            results.append(self.check_health(node))
        return results

registry = NodeRegistry()