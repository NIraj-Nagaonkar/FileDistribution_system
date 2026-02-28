import uuid
from pathlib import Path


def generate_file_id() -> str:
    
    return str(uuid.uuid4())


def save_uploaded_file(uploaded_file, upload_dir: Path) -> Path:
    
    upload_dir.mkdir(parents=True, exist_ok=True)

    file_id = generate_file_id()
    file_extension = Path(uploaded_file.filename).suffix
    saved_path = upload_dir / f"{file_id}{file_extension}"

    with open(saved_path, "wb") as f:
        f.write(uploaded_file.file.read())

    return saved_path, file_id