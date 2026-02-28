"""Configuration management for the FS-Lite controller.

Parses the NODES environment variable to build the cluster topology.
Format: node_1=http://localhost:8001,node_2=http://localhost:8002,...
"""

from typing import List
import os


class ControllerConfig:
    def __init__(self):
        nodes_env = os.getenv("NODES", "")

        # Format: node_1=http://localhost:8001,node_2=http://localhost:8002
        self.nodes: List[dict] = []

        if nodes_env:
            entries = nodes_env.split(",")
            for entry in entries:
                node_id, url = entry.split("=")
                self.nodes.append({"node_id": node_id, "url": url})


config = ControllerConfig()