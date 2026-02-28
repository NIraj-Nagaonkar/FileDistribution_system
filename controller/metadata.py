"""SQLAlchemy-backed manifest persistence for FS-Lite.

Each uploaded file gets a single row in the ``files`` table.
The manifest (a JSON blob) contains everything needed to reconstruct
the file from fragments stored across nodes.
"""

import json
import os
from pathlib import Path
from typing import Any

from sqlalchemy import Column, String, Text, create_engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

_CONTROLLER_DIR = Path("storage/controller")
_CONTROLLER_DIR.mkdir(parents=True, exist_ok=True)

DB_URL = f"sqlite:///{_CONTROLLER_DIR / 'fslite.db'}"

engine = create_engine(DB_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine)

Base = declarative_base()


class FileRecord(Base):
    __tablename__ = "files"

    file_id = Column(String, primary_key=True)
    manifest = Column(Text, nullable=False)


def init_db() -> None:
    """Create all tables if they do not exist."""
    Base.metadata.create_all(bind=engine)


def save_manifest(file_id: str, manifest: dict[str, Any]) -> None:
    """Insert or replace a manifest for *file_id*."""
    with SessionLocal() as session:
        existing = session.get(FileRecord, file_id)
        if existing:
            existing.manifest = json.dumps(manifest)
        else:
            session.add(FileRecord(file_id=file_id, manifest=json.dumps(manifest)))
        session.commit()


def load_manifest(file_id: str) -> dict[str, Any] | None:
    """Return the manifest dict for *file_id*, or ``None``."""
    with SessionLocal() as session:
        record = session.get(FileRecord, file_id)
        if record is None:
            return None
        return json.loads(record.manifest)


def list_file_ids() -> list[str]:
    """Return all stored file IDs."""
    with SessionLocal() as session:
        rows = session.query(FileRecord.file_id).all()
        return [r[0] for r in rows]


def delete_manifest(file_id: str) -> bool:
    """Delete the manifest for *file_id*. Returns True if it existed."""
    with SessionLocal() as session:
        record = session.get(FileRecord, file_id)
        if record is None:
            return False
        session.delete(record)
        session.commit()
        return True
