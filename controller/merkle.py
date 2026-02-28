"""Merkle tree construction and verification for FS-Lite.

Builds a binary SHA-256 Merkle tree from an ordered list of chunk
Content Identifiers (CIDs).  The root hash serves as the file's
tamper-evident fingerprint stored in the manifest.

On download the tree is rebuilt from the reconstructed chunks and
the root is compared to detect any corruption or ordering errors.
"""

import hashlib
from typing import List


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _hash_pair(left: str, right: str) -> str:
    """Hash two hex-digest children into a parent node."""
    combined = (left + right).encode()
    return _sha256(combined)


def build_merkle_root(cids: List[str]) -> str:
    """Build a Merkle tree from *cids* and return the root hash.

    If the number of leaves is odd the last leaf is duplicated to
    complete the pair (standard Merkle padding).

    Args:
        cids: Ordered list of SHA-256 hex-digest chunk identifiers.

    Returns:
        Root hash as a hex-digest string.

    Raises:
        ValueError: If *cids* is empty.
    """
    if not cids:
        raise ValueError("Cannot build Merkle tree from empty CID list")

    # Single leaf — root is the leaf itself
    if len(cids) == 1:
        return cids[0]

    level = list(cids)

    while len(level) > 1:
        next_level: List[str] = []
        for i in range(0, len(level), 2):
            left = level[i]
            right = level[i + 1] if i + 1 < len(level) else level[i]
            next_level.append(_hash_pair(left, right))
        level = next_level

    return level[0]


def verify_merkle_root(cids: List[str], expected_root: str) -> bool:
    """Rebuild the tree and check the root matches *expected_root*."""
    return build_merkle_root(cids) == expected_root
