"""Configuration management for FS-Lite storage nodes.

Reads environment variables:
  - NODE_ID: Unique node identifier
  - STORAGE_PATH: Local directory for fragment storage  
  - BASE_LATENCY_MS: Simulated network latency
  - MAX_STORAGE_MB: Storage capacity limit
"""

import os
from pathlib import Path


class NodeConfig:
    def __init__(self):
        self.node_id: str = os.getenv("NODE_ID", "node_default")
        self.storage_path: Path = Path(
            os.getenv("STORAGE_PATH", f"storage/{self.node_id}")
        )
        self.base_latency_ms: int = int(os.getenv("BASE_LATENCY_MS", "50"))
        self.max_storage_mb: int = int(os.getenv("MAX_STORAGE_MB", "500"))

        self.storage_path.mkdir(parents=True, exist_ok=True)

config = NodeConfig()