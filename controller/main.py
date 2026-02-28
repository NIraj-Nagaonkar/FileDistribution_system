from fastapi import FastAPI
from .node_registry import registry
from .models import ClusterStatus, NodeStatus

app = FastAPI(title="Ground Controller")

@app.get("/cluster", response_model=ClusterStatus)
def cluster_status():
    nodes = registry.get_cluster_status()

    total = len(nodes)
    online = sum(1 for n in nodes if n["status"] == "online")

    return ClusterStatus(
        total_nodes=total,
        online_nodes=online,
        nodes=[NodeStatus(**n) for n in nodes],
    )