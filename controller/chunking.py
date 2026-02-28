import hashlib
from typing import Iterator, Tuple

CHUNK_SIZE = 256 * 1024  # 262,144 bytes

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def chunk_bytes(data: bytes) -> Iterator[Tuple[int, str, bytes]]:
    chunk_index = 0

    for offset in range(0, len(data), CHUNK_SIZE):
        chunk = data[offset:offset + CHUNK_SIZE]
        chunk_id = sha256_bytes(chunk)
        yield chunk_index, chunk_id, chunk
        chunk_index += 1