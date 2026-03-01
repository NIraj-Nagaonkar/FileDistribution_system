"""FS-Lite Event Store — In-memory event log for the Ground Controller.

Tracks system events (uploads, downloads, deletes, health checks) and
exposes them via ``get_events()`` for the Terminal UI view.
"""

from datetime import datetime, timezone
from collections import deque
from typing import Optional

_events: deque = deque(maxlen=200)
_counter = 0


def add_event(
    event_type: str,
    source: str,
    message: str,
    level: str = "INFO",
) -> None:
    """Append an event to the in-memory log.

    Args:
        event_type: Category tag (INFO, HEAL, CRIT, WARN, UPLOAD, DOWN).
        source: Origin identifier (e.g. 'controller', 'node_1').
        message: Human-readable event description.
        level: Severity level.
    """
    global _counter
    _counter += 1
    _events.append({
        "id": _counter,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "type": event_type,
        "source": source,
        "message": message,
        "level": level,
    })


def get_events(limit: int = 100) -> list[dict]:
    """Return the most recent *limit* events."""
    return list(_events)[-limit:]
