"""Reed-Solomon erasure coding for FS-Lite (K=2, N=adaptive).

Implements K=2 fixed data shards with adaptive N total shards based on
available nodes. Uses zfec library for GF(2^8) Reed-Solomon encoding.

Each chunk pair forms an EC group. If total chunks are odd, a dummy
zero-padded chunk is appended to complete the final group.
"""

from typing import Iterator, List, Tuple
from zfec import Decoder, Encoder

# ---- Types ----
# (chunk_index, chunk_id, chunk_bytes)
Chunk = Tuple[int, str, bytes]
# (group_index, fragment_index, fragment_bytes)
Fragment = Tuple[int, int, bytes]

# ---- Configuration ----
K = 2  # data shards — fixed, do not change without pipeline redesign

# ---- Internal helpers ----

def _pad_chunk(data: bytes, target_size: int) -> bytes:
    """Zero-pad *data* to *target_size*."""
    if len(data) >= target_size:
        return data
    return data + bytes(target_size - len(data))


def _make_dummy_chunk(reference: Chunk) -> Chunk:
    """
    Create a deterministic zero-filled dummy chunk whose size matches
    *reference*.  Used to complete the last EC group when the total
    chunk count is odd.
    """
    idx, _, data = reference
    return (idx + 1, "PAD", bytes(len(data)))

# Encoding

def erasure_encode_k2(
    chunks: Iterator[Chunk],
    node_count: int,
) -> Iterator[List[Fragment]]:
    """Adaptive Reed-Solomon encoding over sequential chunk pairs.

    Groups the incoming *chunks* into sequential pairs (K = 2).
    Each pair is independently encoded with RS(K, *node_count*) via zfec,
    producing exactly *node_count* fragments per group.

    If the total number of chunks is odd the last group is completed
    with a zero-padded dummy chunk of matching size.

    Args:
        chunks:     Ordered iterator of ``(chunk_index, chunk_id, chunk_bytes)``.
        node_count: Number of **online** storage nodes (*N*).
                    Must satisfy ``node_count >= K``.

    Yields:
        One ``List[Fragment]`` per EC group.  Each list contains
        *node_count* tuples ``(group_index, fragment_index, fragment_bytes)``.

    Raises:
        ValueError: If *node_count* < K.
    """
    if node_count < K:
        raise ValueError(
            f"Need at least K={K} online nodes, got {node_count}"
        )

    encoder = Encoder(K, node_count)

    group_index = 0
    group: List[Chunk] = []

    for chunk in chunks:
        group.append(chunk)

        if len(group) == K:
            yield _encode_group(group, encoder, group_index)
            group_index += 1
            group = []

    # Handle odd final chunk
    if group:
        group.append(_make_dummy_chunk(group[0]))
        yield _encode_group(group, encoder, group_index)

def _encode_group(
    group: List[Chunk],
    encoder: Encoder,
    group_index: int,
) -> List[Fragment]:
    """Encode one chunk pair into *N* fragments."""
    _, _, data_a = group[0]
    _, _, data_b = group[1]

    # zfec requires equal-sized inputs
    size = max(len(data_a), len(data_b))
    data_a = _pad_chunk(data_a, size)
    data_b = _pad_chunk(data_b, size)

    shards = encoder.encode([data_a, data_b])

    return [
        (group_index, frag_index, frag_bytes)
        for frag_index, frag_bytes in enumerate(shards)
    ]

# Decoding

def erasure_decode_k2(
    fragment_groups: Iterator[List[Tuple[int, bytes]]],
    k: int,
    n: int,
) -> Iterator[Tuple[bytes, bytes]]:
    """Adaptive Reed-Solomon decoding — mirrors :func:`erasure_encode_k2`.

    For every EC group, accepts at least *k* fragments (with their
    original shard indices) and reconstructs the two original data
    chunks that were paired during encoding.

    Args:
        fragment_groups:
            Iterator where each element is a list of
            ``(fragment_index, fragment_bytes)`` tuples belonging to
            the same EC group.  At least *k* **distinct** fragments
            are required per group.  Duplicate indices are silently
            ignored (first occurrence wins).  Order within the list
            does not matter.
        k:  Number of data shards (must equal module constant ``K = 2``).
        n:  Total number of shards used during encoding.

    Yields:
        ``(chunk_0_bytes, chunk_1_bytes)`` for each group.

    Raises:
        ValueError: On parameter violations or insufficient fragments.
    """
    if k != K:
        raise ValueError(f"k must equal {K}, got {k}")
    if n < K:
        raise ValueError(f"n must be >= K={K}, got {n}")

    decoder = Decoder(K, n)

    for group_fragments in fragment_groups:
        # De-duplicate by fragment_index, keep first occurrence
        seen: dict[int, bytes] = {}
        for frag_index, frag_bytes in group_fragments:
            if frag_index not in seen:
                seen[frag_index] = frag_bytes

        if len(seen) < K:
            raise ValueError(
                f"Need at least K={K} fragments to decode a group, "
                f"got {len(seen)}"
            )

        # Select any K fragments
        selected = list(seen.items())[:K]
        indices = [idx for idx, _ in selected]
        shares = [data for _, data in selected]

        decoded = decoder.decode(shares, indices)
        yield (decoded[0], decoded[1])