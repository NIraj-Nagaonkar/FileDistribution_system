"""In-memory LRU fragment cache for the controller.

Caches raw fragment bytes (post-fetch, pre-decrypt) keyed by
``file_id_gX_fY`` chunk IDs so that repeated downloads of the same
file avoid hitting storage nodes.

The cache is bounded by ``max_items`` (default 512) and evicts
least-recently-used entries automatically via :class:`OrderedDict`.
"""

from collections import OrderedDict
from threading import Lock
from typing import Optional


class FragmentCache:
    """Thread-safe LRU cache for fragment bytes."""

    def __init__(self, max_items: int = 512):
        self._max = max_items
        self._store: OrderedDict[str, bytes] = OrderedDict()
        self._lock = Lock()
        self._hits = 0
        self._misses = 0

    # ── Public API ──────────────────────────────────────────────

    def get(self, key: str) -> Optional[bytes]:
        """Return cached bytes or ``None`` on miss."""
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
                self._hits += 1
                return self._store[key]
            self._misses += 1
            return None

    def put(self, key: str, data: bytes) -> None:
        """Insert *data* under *key*, evicting LRU if full."""
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
                self._store[key] = data
                return
            if len(self._store) >= self._max:
                self._store.popitem(last=False)  # evict oldest
            self._store[key] = data

    def invalidate(self, key: str) -> None:
        """Remove a single entry (e.g. after a re-upload)."""
        with self._lock:
            self._store.pop(key, None)

    def clear(self) -> None:
        """Flush the entire cache."""
        with self._lock:
            self._store.clear()
            self._hits = 0
            self._misses = 0

    @property
    def stats(self) -> dict:
        with self._lock:
            total = self._hits + self._misses
            return {
                "size": len(self._store),
                "max": self._max,
                "hits": self._hits,
                "misses": self._misses,
                "hit_rate": round(self._hits / total, 3) if total else 0.0,
            }


# Module-level singleton
cache = FragmentCache()
