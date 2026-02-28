import lz4.frame

def compress_bytes(data: bytes) -> bytes:
    return lz4.frame.compress(
        data,
        compression_level=0,   # fast, default
        block_size=lz4.frame.BLOCKSIZE_DEFAULT,
        content_checksum=True
    )

def decompress_bytes(data: bytes) -> bytes:
    return lz4.frame.decompress(data)