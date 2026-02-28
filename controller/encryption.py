"""AES-256-GCM fragment encryption for FS-Lite.

Each file gets a unique 256-bit key generated at upload time.
Every fragment is independently encrypted with a random 96-bit nonce.
The ciphertext format per fragment is:  nonce (12 B) || ciphertext || tag (16 B).

The per-file key is stored in the manifest (base64-encoded).
In production this would be wrapped by a KMS; for the hackathon the
raw key in the manifest is acceptable.
"""

import os
import base64

from Crypto.Cipher import AES


# ── Key management ──────────────────────────────────────────────────

def generate_key() -> bytes:
    """Generate a random AES-256 key (32 bytes)."""
    return os.urandom(32)


def key_to_b64(key: bytes) -> str:
    """Encode key for JSON-safe manifest storage."""
    return base64.b64encode(key).decode()


def key_from_b64(b64: str) -> bytes:
    """Decode key from manifest."""
    return base64.b64decode(b64)


# ── Encrypt / Decrypt ───────────────────────────────────────────────

def encrypt_fragment(plaintext: bytes, key: bytes) -> bytes:
    """Encrypt *plaintext* with AES-256-GCM.

    Returns ``nonce (12) || ciphertext || tag (16)``.
    """
    nonce = os.urandom(12)
    cipher = AES.new(key, AES.MODE_GCM, nonce=nonce)
    ciphertext, tag = cipher.encrypt_and_digest(plaintext)
    return nonce + ciphertext + tag


def decrypt_fragment(blob: bytes, key: bytes) -> bytes:
    """Decrypt a blob produced by :func:`encrypt_fragment`.

    Raises ``ValueError`` on authentication failure (tampered data).
    """
    if len(blob) < 28:  # 12 nonce + 0 data + 16 tag minimum
        raise ValueError("Ciphertext too short")
    nonce = blob[:12]
    tag = blob[-16:]
    ciphertext = blob[12:-16]
    cipher = AES.new(key, AES.MODE_GCM, nonce=nonce)
    try:
        return cipher.decrypt_and_verify(ciphertext, tag)
    except ValueError:
        raise ValueError("AES-GCM authentication failed — fragment tampered or wrong key")
