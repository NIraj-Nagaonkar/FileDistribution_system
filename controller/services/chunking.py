
#Provide Chunks there Hash ID

from config import CHUNK_SIZE
import hashlib

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def chunk_file(file_path: str):
  
    chunk_index = 0

    with open(file_path, "rb") as f:
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break

            chunk_id = sha256_bytes(chunk)

            yield chunk_index, chunk_id, chunk

            chunk_index += 1