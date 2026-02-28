"""CRUSH-Lite — deterministic, health-weighted fragment placement.

Implements a simplified version of the CRUSH (Controlled Replication
Under Scalable Hashing) algorithm used in Ceph.

For each fragment the algorithm computes a weighted hash score per
candidate node:

    score(node) = hash(fragment_key || node_id) * node_weight

Nodes are ranked by descending score and the top-ranked node is
selected.  The weight incorporates both **available capacity** and
**health** (latency), so fragments naturally flow to healthier,
emptier nodes without explicit sorting or rotation.

This is deterministic: given the same fragment key and cluster state,
the same node is always chosen — enabling consistent placement
without a central lookup table.
"""

import hashlib
import struct


def _weighted_score(fragment_key: str, node_id: str, weight: float) -> float:
    """Compute the CRUSH score for a (fragment, node) pair.

    Uses the first 8 bytes of SHA-256(fragment_key || node_id) as a
    uniform pseudo-random value in [0, 1), multiplied by *weight*.
    """
    h = hashlib.sha256(f"{fragment_key}|{node_id}".encode()).digest()
    # Interpret first 8 bytes as uint64 ∈ [0, 2^64)
    raw = struct.unpack(">Q", h[:8])[0]
    uniform = raw / (2**64)  # → [0.0, 1.0)
    return uniform * weight


def _node_weight(node: dict) -> float:
    """Derive a placement weight from node health metrics.

    weight = available_mb / (1 + latency_factor)

    This favours nodes with more free space and lower latency.
    A completely full or offline node gets weight ~0.
    """
    used = node.get("storage_used_mb") or 0.0
    total = node.get("max_storage_mb") or 500
    available = max(total - used, 0.0)

    latency_ms = node.get("base_latency_ms") or 50
    # Normalise latency to a 0-1 factor (50 ms baseline → factor 1.0)
    latency_factor = latency_ms / 50.0

    return available / (1.0 + latency_factor)


def crush_select(
    fragment_key: str,
    online_nodes: list[dict],
    count: int = 1,
) -> list[dict]:
    """Select *count* distinct nodes for *fragment_key* via CRUSH-Lite.

    Args:
        fragment_key: Unique identifier for the fragment (e.g. ``file_g0_f2``).
        online_nodes: List of node dicts (must include ``node_id``).
        count:        How many nodes to select (default 1).

    Returns:
        Ordered list of the *count* highest-scoring nodes.

    Raises:
        ValueError: If fewer than *count* nodes are available.
    """
    if len(online_nodes) < count:
        raise ValueError(
            f"CRUSH needs {count} nodes, only {len(online_nodes)} available"
        )

    scored = [
        (_weighted_score(fragment_key, n["node_id"], _node_weight(n)), n)
        for n in online_nodes
    ]
    scored.sort(key=lambda x: x[0], reverse=True)

    return [node for _, node in scored[:count]]
