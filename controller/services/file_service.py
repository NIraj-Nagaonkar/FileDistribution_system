"""Upload & download orchestration — the full ingest / retrieval pipeline.

Upload:   file bytes → compress → chunk → CID → EC encode → AES-256-GCM encrypt
          → CRUSH-Lite distribute → Merkle tree → persist manifest
Download: load manifest → cache-aware async parallel fetch (asyncio.gather)
          → AES-256-GCM decrypt → EC decode → reassemble → decompress
          → Merkle verify → stream to client

Upload uses ThreadPoolExecutor for distribution.
Download uses asyncio.gather() + httpx.AsyncClient for parallel fragment fetch.
Placement uses CRUSH-Lite (hash-weighted, deterministic).
"""

import asyncio
import base64
import hashlib
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import Any

import httpx
import requests

from ..chunking import chunk_bytes
from ..compression import compress_bytes, decompress_bytes
from ..crush import crush_select
from ..encryption import (
    generate_key, key_to_b64, key_from_b64,
    encrypt_fragment, decrypt_fragment,
)
from ..erasure_encoding import K, erasure_encode_k2, erasure_decode_k2
from ..fragment_cache import cache as frag_cache
from ..merkle import build_merkle_root, verify_merkle_root
from ..metadata import save_manifest, load_manifest
from ..node_registry import registry


def generate_file_id() -> str:
    return str(uuid.uuid4())


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _fragment_id(file_id: str, group_index: int, fragment_index: int) -> str:
    """Deterministic, collision-free key for a fragment on a node."""
    return f"{file_id}_g{group_index}_f{fragment_index}"


def _get_online_nodes() -> list[dict]:
    """Return online nodes (unordered — CRUSH handles placement)."""
    statuses = registry.get_cluster_status()
    return [n for n in statuses if n["status"] == "online"]


def _store_fragment_on_node(
    node: dict,
    chunk_id: str,
    fragment_bytes: bytes,
) -> str:
    """POST a single fragment to a node's /store_chunk endpoint.

    Returns the node_id on success so the caller can record placement.
    """
    data_b64 = base64.b64encode(fragment_bytes).decode()
    frag_hash = _sha256(fragment_bytes)

    resp = requests.post(
        f"{node['url']}/store_chunk",
        json={
            "chunk_id": chunk_id,
            "data": data_b64,
            "hash": frag_hash,
        },
        timeout=30,
    )
    resp.raise_for_status()
    return node["node_id"]


def upload_file(file_bytes: bytes, filename: str | None = None) -> dict[str, Any]:
    """Execute the full upload pipeline. Returns ``{"file_id": …}``."""

    # 1. Generate stable file ID
    file_id = generate_file_id()

    # 2. File integrity hash (on original bytes)
    file_hash = _sha256(file_bytes)
    original_size = len(file_bytes)

    # 3. Compress
    compressed = compress_bytes(file_bytes)
    compressed_size = len(compressed)

    # 4. Chunk + collect CIDs for Merkle tree
    chunks = list(chunk_bytes(compressed))
    total_chunks = len(chunks)
    chunk_sizes = [len(c) for _, _, c in chunks]
    chunk_cids = [cid for _, cid, _ in chunks]

    # 5. Determine active nodes
    online_nodes = _get_online_nodes()
    n = len(online_nodes)

    if n < K:
        raise ValueError(
            f"Not enough online nodes: need >= {K}, have {n}"
        )

    # 6. Erasure encode (adaptive: N = online node count)
    groups = list(erasure_encode_k2(iter(chunks), node_count=n))
    group_count = len(groups)

    # 7. Generate per-file AES-256 key
    aes_key = generate_key()

    # 8. Encrypt + distribute ALL fragments via CRUSH-Lite placement.
    #    Fragment hashes are computed on the *encrypted* bytes (what nodes store).
    placement: dict[str, dict[str, str]] = {}
    fragment_hashes: dict[str, dict[str, str]] = {}

    with ThreadPoolExecutor(max_workers=n) as pool:
        futures: dict = {}
        for group_frags in groups:
            # Select N distinct nodes for this group — guarantees each
            # fragment lands on a different node (rack-aware placement).
            group_index_0 = group_frags[0][0]
            group_key = _fragment_id(file_id, group_index_0, 0)
            group_nodes = crush_select(group_key, online_nodes, count=n)

            for group_index, frag_index, frag_bytes in group_frags:
                # Encrypt fragment
                encrypted = encrypt_fragment(frag_bytes, aes_key)

                chunk_id = _fragment_id(file_id, group_index, frag_index)
                gi_s, fi_s = str(group_index), str(frag_index)

                # Hash of encrypted bytes (what nodes actually store)
                fragment_hashes.setdefault(gi_s, {})[fi_s] = _sha256(encrypted)

                # Assign fragment to its dedicated node within the group
                node = group_nodes[frag_index]

                fut = pool.submit(
                    _store_fragment_on_node, node, chunk_id, encrypted,
                )
                futures[fut] = (gi_s, fi_s)

        for fut in as_completed(futures):
            gi_s, fi_s = futures[fut]
            node_id = fut.result()  # raises on failure
            placement.setdefault(gi_s, {})[fi_s] = node_id

    # Invalidate registry cache so next upload sees fresh capacity
    registry.invalidate_cache()

    # 9. Build Merkle tree from chunk CIDs
    merkle_root = build_merkle_root(chunk_cids)

    # 10. Build manifest
    manifest: dict[str, Any] = {
        "file_id": file_id,
        "filename": filename,
        "original_size": original_size,
        "compressed_size": compressed_size,
        "file_hash": file_hash,
        "merkle_root": merkle_root,
        "chunk_cids": chunk_cids,
        "total_chunks": total_chunks,
        "K": K,
        "N": n,
        "group_count": group_count,
        "chunk_sizes": chunk_sizes,
        "fragment_hashes": fragment_hashes,
        "placement": placement,
        "node_urls": {nd["node_id"]: nd["url"] for nd in online_nodes},
        "aes_key": key_to_b64(aes_key),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    # 11. Persist manifest (survives controller restart)
    save_manifest(file_id, manifest)

    return {"file_id": file_id}


def upload_file_verbose(file_bytes: bytes, filename: str | None = None) -> dict[str, Any]:
    """Upload with detailed pipeline stage telemetry for the Playground UI."""
    import time

    stages: list[dict] = []
    file_id = generate_file_id()

    # Stage 1: Integrity hash
    t0 = time.perf_counter()
    file_hash = _sha256(file_bytes)
    original_size = len(file_bytes)
    stages.append({
        "name": "SHA-256 Hash",
        "detail": f"Computed file integrity hash: {file_hash[:16]}…",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "input_size": original_size,
    })

    # Stage 2: Compress
    t0 = time.perf_counter()
    compressed = compress_bytes(file_bytes)
    compressed_size = len(compressed)
    ratio = (1 - compressed_size / original_size) * 100 if original_size > 0 else 0
    stages.append({
        "name": "LZ4 Compression",
        "detail": f"{original_size:,} B → {compressed_size:,} B ({ratio:.1f}% reduction)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "input_size": original_size,
        "output_size": compressed_size,
    })

    # Stage 3: Chunking
    t0 = time.perf_counter()
    chunks = list(chunk_bytes(compressed))
    total_chunks = len(chunks)
    chunk_sizes = [len(c) for _, _, c in chunks]
    chunk_cids = [cid for _, cid, _ in chunks]
    stages.append({
        "name": "Chunking",
        "detail": f"Split into {total_chunks} chunk(s), CIDs computed",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "chunks": total_chunks,
    })

    # Stage 4: Online nodes
    online_nodes = _get_online_nodes()
    n = len(online_nodes)
    if n < K:
        raise ValueError(f"Not enough online nodes: need >= {K}, have {n}")

    stages.append({
        "name": "Node Discovery",
        "detail": f"{n} online node(s): {', '.join(nd['node_id'] for nd in online_nodes)}",
        "duration_ms": 0,
        "online_nodes": n,
    })

    # Stage 5: Erasure encode
    t0 = time.perf_counter()
    groups = list(erasure_encode_k2(iter(chunks), node_count=n))
    group_count = len(groups)
    total_frags = sum(len(g) for g in groups)
    stages.append({
        "name": f"Reed-Solomon RS({K},{n})",
        "detail": f"{total_chunks} chunks → {group_count} group(s), {total_frags} total fragments",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "groups": group_count,
        "fragments": total_frags,
    })

    # Stage 6: Encrypt
    t0 = time.perf_counter()
    aes_key = generate_key()
    stages.append({
        "name": "AES-256-GCM Key",
        "detail": "Generated per-file encryption key (256-bit)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 7: Encrypt + distribute
    t0 = time.perf_counter()
    placement: dict[str, dict[str, str]] = {}
    fragment_hashes: dict[str, dict[str, str]] = {}
    placement_details: list[str] = []

    with ThreadPoolExecutor(max_workers=n) as pool:
        futures: dict = {}
        for group_frags in groups:
            # Select N distinct nodes for this group — guarantees each
            # fragment lands on a different node (rack-aware placement).
            group_index_0 = group_frags[0][0]
            group_key = _fragment_id(file_id, group_index_0, 0)
            group_nodes = crush_select(group_key, online_nodes, count=n)

            for group_index, frag_index, frag_bytes in group_frags:
                encrypted = encrypt_fragment(frag_bytes, aes_key)
                chunk_id = _fragment_id(file_id, group_index, frag_index)
                gi_s, fi_s = str(group_index), str(frag_index)
                fragment_hashes.setdefault(gi_s, {})[fi_s] = _sha256(encrypted)
                node = group_nodes[frag_index]
                placement_details.append(f"g{group_index}/f{frag_index} → {node['node_id']}")
                fut = pool.submit(_store_fragment_on_node, node, chunk_id, encrypted)
                futures[fut] = (gi_s, fi_s)

        for fut in as_completed(futures):
            gi_s, fi_s = futures[fut]
            node_id = fut.result()
            placement.setdefault(gi_s, {})[fi_s] = node_id

    registry.invalidate_cache()
    stages.append({
        "name": "Encrypt + CRUSH Distribute",
        "detail": f"AES-256-GCM encrypted & placed {total_frags} fragments via CRUSH-Lite (node-diverse: {n} distinct nodes/group)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "placements": placement_details,
    })

    # Stage 8: Merkle tree
    t0 = time.perf_counter()
    merkle_root = build_merkle_root(chunk_cids)
    stages.append({
        "name": "Merkle Tree",
        "detail": f"Root: {merkle_root[:16]}… ({total_chunks} leaves)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 9: Persist manifest
    t0 = time.perf_counter()
    manifest: dict[str, Any] = {
        "file_id": file_id,
        "filename": filename,
        "original_size": original_size,
        "compressed_size": compressed_size,
        "file_hash": file_hash,
        "merkle_root": merkle_root,
        "chunk_cids": chunk_cids,
        "total_chunks": total_chunks,
        "K": K,
        "N": n,
        "group_count": group_count,
        "chunk_sizes": chunk_sizes,
        "fragment_hashes": fragment_hashes,
        "placement": placement,
        "node_urls": {nd["node_id"]: nd["url"] for nd in online_nodes},
        "aes_key": key_to_b64(aes_key),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    save_manifest(file_id, manifest)
    stages.append({
        "name": "Persist Manifest",
        "detail": f"Saved to SQLite (file_id={file_id[:8]}…)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    return {
        "file_id": file_id,
        "filename": filename,
        "original_size": original_size,
        "compressed_size": compressed_size,
        "stages": stages,
    }


# ─────────────────────────────────────────────────────────────────────
#  Download / Reconstruction  (async — asyncio.gather + httpx)
# ─────────────────────────────────────────────────────────────────────


async def _fetch_fragment_async(
    client: httpx.AsyncClient,
    node_url: str,
    chunk_id: str,
    frag_index: int,
    group_index: int,
) -> tuple[int, int, bytes]:
    """Fetch a single fragment. Returns ``(group_index, frag_index, raw_bytes)``.

    Checks the in-memory LRU cache first; populates it after a network fetch.
    """
    cached = frag_cache.get(chunk_id)
    if cached is not None:
        return group_index, frag_index, cached

    resp = await client.get(
        f"{node_url}/get_chunk/{chunk_id}",
        timeout=30.0,
    )
    resp.raise_for_status()
    data_b64 = resp.json()["data"]
    raw = base64.b64decode(data_b64)

    frag_cache.put(chunk_id, raw)
    return group_index, frag_index, raw


async def download_file(file_id: str) -> dict[str, Any]:
    """Execute the full async download pipeline.

    Uses ``asyncio.gather()`` + ``httpx.AsyncClient`` for parallel fragment
    fetching, then decrypts, decodes, decompresses, verifies, and returns
    the reconstructed file.

    Returns ``{"filename": …, "data": bytes, "size": int, "file_hash": str}``.
    """

    # 1. Load manifest
    manifest = load_manifest(file_id)
    if manifest is None:
        raise FileNotFoundError(f"No manifest for file_id={file_id}")

    k = manifest["K"]
    n = manifest["N"]
    total_chunks = manifest["total_chunks"]
    group_count = manifest["group_count"]
    placement = manifest["placement"]
    node_urls = manifest["node_urls"]
    file_hash = manifest["file_hash"]
    filename = manifest.get("filename", file_id)
    chunk_sizes = manifest.get("chunk_sizes")
    chunk_cids = manifest.get("chunk_cids")
    merkle_root = manifest.get("merkle_root")
    fragment_hashes = manifest.get("fragment_hashes")
    aes_key_b64 = manifest.get("aes_key")
    aes_key = key_from_b64(aes_key_b64) if aes_key_b64 else None

    # 2. Parallel-fetch ALL fragments via asyncio.gather() (cache-aware).
    async with httpx.AsyncClient() as client:
        tasks = []
        task_meta: list[tuple[int, str]] = []  # (group_index, frag_idx_str)

        for gi in range(group_count):
            grp_placement = placement[str(gi)]
            for frag_idx_str, node_id in grp_placement.items():
                frag_index = int(frag_idx_str)
                chunk_id = _fragment_id(file_id, gi, frag_index)
                url = node_urls[node_id]
                tasks.append(
                    _fetch_fragment_async(
                        client, url, chunk_id, frag_index, gi,
                    )
                )
                task_meta.append((gi, frag_idx_str))

        results = await asyncio.gather(*tasks, return_exceptions=True)

    # 3. Process results — decrypt, verify, collect per-group.
    group_results: dict[int, list[tuple[int, bytes]]] = {
        gi: [] for gi in range(group_count)
    }
    group_satisfied: set[int] = set()
    errors: list[str] = []

    for (gi, fi_s), result in zip(task_meta, results):
        if gi in group_satisfied:
            continue

        if isinstance(result, Exception):
            errors.append(f"g{gi}/f{fi_s}: {result}")
            continue

        _, frag_idx, encrypted_data = result

        # Per-fragment integrity check (on encrypted bytes)
        if fragment_hashes:
            expected = fragment_hashes.get(str(gi), {}).get(str(frag_idx))
            if expected and _sha256(encrypted_data) != expected:
                errors.append(f"g{gi}/f{frag_idx}: hash mismatch")
                continue

        # AES-256-GCM decrypt
        if aes_key:
            try:
                plain_data = decrypt_fragment(encrypted_data, aes_key)
            except ValueError as e:
                errors.append(f"g{gi}/f{frag_idx}: {e}")
                continue
        else:
            plain_data = encrypted_data

        group_results[gi].append((frag_idx, plain_data))
        if len(group_results[gi]) >= k:
            group_satisfied.add(gi)

    # Validate all groups have enough fragments
    for gi in range(group_count):
        if len(group_results[gi]) < k:
            raise ValueError(
                f"Group {gi}: need {k} fragments, got {len(group_results[gi])}. "
                f"Errors: {'; '.join(errors)}"
            )

    fragment_groups = [group_results[gi] for gi in range(group_count)]

    # 4. Erasure decode → chunk pairs
    decoded_chunks: list[bytes] = []
    for chunk_pair in erasure_decode_k2(iter(fragment_groups), k=k, n=n):
        decoded_chunks.append(chunk_pair[0])
        decoded_chunks.append(chunk_pair[1])

    # 5. Trim to actual chunk count (last group may have a padding dummy)
    decoded_chunks = decoded_chunks[:total_chunks]

    # 6. Trim each chunk to its original size (remove zero-padding from EC)
    if chunk_sizes:
        decoded_chunks = [
            chunk[:size]
            for chunk, size in zip(decoded_chunks, chunk_sizes)
        ]

    # 7. Merkle tree verification
    if merkle_root and chunk_cids:
        from ..chunking import sha256_bytes
        rebuilt_cids = [sha256_bytes(c) for c in decoded_chunks]
        if not verify_merkle_root(rebuilt_cids, merkle_root):
            raise ValueError(
                "Merkle root mismatch — chunk integrity or ordering compromised"
            )

    # 8. Reassemble compressed stream
    compressed = b"".join(decoded_chunks)

    # 9. Decompress
    original = decompress_bytes(compressed)

    # 10. Verify file-level integrity
    actual_hash = _sha256(original)
    if actual_hash != file_hash:
        raise ValueError(
            f"Hash mismatch: expected {file_hash[:16]}… got {actual_hash[:16]}…"
        )

    return {
        "filename": filename,
        "data": original,
        "size": len(original),
        "file_hash": file_hash,
    }


async def download_file_verbose(file_id: str) -> dict[str, Any]:
    """Download with detailed pipeline stage telemetry for the Playground UI."""
    import time

    stages: list[dict] = []

    # Stage 1: Load manifest
    t0 = time.perf_counter()
    manifest = load_manifest(file_id)
    if manifest is None:
        raise FileNotFoundError(f"No manifest for file_id={file_id}")

    k = manifest["K"]
    n = manifest["N"]
    total_chunks = manifest["total_chunks"]
    group_count = manifest["group_count"]
    placement = manifest["placement"]
    node_urls = manifest["node_urls"]
    file_hash = manifest["file_hash"]
    filename = manifest.get("filename", file_id)
    chunk_sizes = manifest.get("chunk_sizes")
    chunk_cids = manifest.get("chunk_cids")
    merkle_root = manifest.get("merkle_root")
    fragment_hashes = manifest.get("fragment_hashes")
    aes_key_b64 = manifest.get("aes_key")
    aes_key = key_from_b64(aes_key_b64) if aes_key_b64 else None

    total_frags = sum(len(placement[str(gi)]) for gi in range(group_count))
    stages.append({
        "name": "Load Manifest",
        "detail": f"RS({k},{n}), {group_count} groups, {total_frags} fragments, {total_chunks} chunks",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 2: Parallel fetch
    t0 = time.perf_counter()
    fetch_details: list[str] = []
    async with httpx.AsyncClient() as client:
        tasks = []
        task_meta: list[tuple[int, str]] = []

        for gi in range(group_count):
            grp_placement = placement[str(gi)]
            for frag_idx_str, node_id in grp_placement.items():
                frag_index = int(frag_idx_str)
                chunk_id = _fragment_id(file_id, gi, frag_index)
                url = node_urls.get(node_id, "")
                tasks.append(
                    _fetch_fragment_async(client, url, chunk_id, frag_index, gi)
                )
                task_meta.append((gi, frag_idx_str))
                fetch_details.append(f"g{gi}/f{frag_idx_str} ← {node_id}")

        results = await asyncio.gather(*tasks, return_exceptions=True)

    stages.append({
        "name": "Parallel Fetch",
        "detail": f"Fetched {total_frags} fragments from {len(set(node_urls.values()))} node(s)",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "fetches": fetch_details,
    })

    # Stage 3: Decrypt + verify
    t0 = time.perf_counter()
    group_results: dict[int, list[tuple[int, bytes]]] = {
        gi: [] for gi in range(group_count)
    }
    group_satisfied: set[int] = set()
    errors: list[str] = []
    decrypted_count = 0

    for (gi, fi_s), result in zip(task_meta, results):
        if gi in group_satisfied:
            continue

        if isinstance(result, Exception):
            errors.append(f"g{gi}/f{fi_s}: {result}")
            continue

        _, frag_idx, encrypted_data = result

        if fragment_hashes:
            expected = fragment_hashes.get(str(gi), {}).get(str(frag_idx))
            if expected and _sha256(encrypted_data) != expected:
                errors.append(f"g{gi}/f{frag_idx}: hash mismatch")
                continue

        if aes_key:
            try:
                plain_data = decrypt_fragment(encrypted_data, aes_key)
            except ValueError as e:
                errors.append(f"g{gi}/f{frag_idx}: {e}")
                continue
        else:
            plain_data = encrypted_data

        decrypted_count += 1
        group_results[gi].append((frag_idx, plain_data))
        if len(group_results[gi]) >= k:
            group_satisfied.add(gi)

    for gi in range(group_count):
        if len(group_results[gi]) < k:
            raise ValueError(
                f"Group {gi}: need {k} fragments, got {len(group_results[gi])}. "
                f"Errors: {'; '.join(errors)}"
            )

    stages.append({
        "name": "AES-256-GCM Decrypt + Verify",
        "detail": f"Decrypted {decrypted_count} fragments, hash-verified" +
                  (f" ({len(errors)} error(s) tolerated)" if errors else ""),
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        "errors": errors if errors else None,
    })

    # Stage 4: Erasure decode
    t0 = time.perf_counter()
    fragment_groups = [group_results[gi] for gi in range(group_count)]
    decoded_chunks: list[bytes] = []
    for chunk_pair in erasure_decode_k2(iter(fragment_groups), k=k, n=n):
        decoded_chunks.append(chunk_pair[0])
        decoded_chunks.append(chunk_pair[1])
    decoded_chunks = decoded_chunks[:total_chunks]
    if chunk_sizes:
        decoded_chunks = [
            chunk[:size] for chunk, size in zip(decoded_chunks, chunk_sizes)
        ]

    stages.append({
        "name": f"Reed-Solomon Decode RS({k},{n})",
        "detail": f"Reconstructed {total_chunks} original chunk(s) from {decrypted_count} fragments",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 5: Merkle verify
    t0 = time.perf_counter()
    merkle_ok = True
    if merkle_root and chunk_cids:
        from ..chunking import sha256_bytes
        rebuilt_cids = [sha256_bytes(c) for c in decoded_chunks]
        merkle_ok = verify_merkle_root(rebuilt_cids, merkle_root)
        if not merkle_ok:
            raise ValueError("Merkle root mismatch — chunk integrity or ordering compromised")

    stages.append({
        "name": "Merkle Verification",
        "detail": f"Root: {merkle_root[:16]}… — {'PASS ✓' if merkle_ok else 'FAIL ✗'}",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 6: Decompress
    t0 = time.perf_counter()
    compressed = b"".join(decoded_chunks)
    original = decompress_bytes(compressed)
    stages.append({
        "name": "LZ4 Decompress",
        "detail": f"{len(compressed):,} B → {len(original):,} B",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    # Stage 7: Final integrity
    t0 = time.perf_counter()
    actual_hash = _sha256(original)
    hash_ok = actual_hash == file_hash
    if not hash_ok:
        raise ValueError(f"Hash mismatch: expected {file_hash[:16]}… got {actual_hash[:16]}…")

    stages.append({
        "name": "SHA-256 Final Verify",
        "detail": f"Hash: {file_hash[:16]}… — PASS ✓",
        "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
    })

    return {
        "filename": filename,
        "data": original,
        "size": len(original),
        "file_hash": file_hash,
        "stages": stages,
    }