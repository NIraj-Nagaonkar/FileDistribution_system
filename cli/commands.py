"""FS-Lite CLI commands — clean terminal interface."""

import os
from pathlib import Path
from typing import Optional

import httpx
import typer
from rich import box
from rich.console import Console
from rich.panel import Panel
from rich.progress import (
    Progress,
    SpinnerColumn,
    BarColumn,
    TextColumn,
    DownloadColumn,
    TransferSpeedColumn,
    TimeRemainingColumn,
)
from rich.table import Table
from rich.tree import Tree

app = typer.Typer(
    name="fslite",
    help="FS-Lite — Distributed File System CLI",
    no_args_is_help=True,
    rich_markup_mode="rich",
)

console = Console()

DEFAULT_URL = "http://localhost:9000"

TITLE = "[bold cyan]FS-Lite[/bold cyan]"
OK = "[green]OK[/green]"
ERR = "[red]ERROR[/red]"


def _base_url() -> str:
    return os.environ.get("FSLITE_URL", DEFAULT_URL)


def _fmt_size(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if abs(n) < 1024:
            return f"{n:,.1f} {unit}" if unit != "B" else f"{n:,} {unit}"
        n /= 1024
    return f"{n:,.1f} TB"


def _status_dot(status: str) -> str:
    return "[green]ONLINE[/green]" if status == "online" else "[red]OFFLINE[/red]"


# ── STATUS ──────────────────────────────────────────────────────────


@app.command()
def status(
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    url = base_url or _base_url()

    try:
        with httpx.Client(base_url=url, timeout=15) as c:
            r = c.get("/cluster")
            r.raise_for_status()
    except Exception as e:
        console.print(f"{ERR} Cannot connect to controller at {url}")
        raise typer.Exit(1)

    data = r.json()
    total = data["total_nodes"]
    online = data["online_nodes"]

    tree = Tree("Nodes")

    for node in data["nodes"]:
        storage_used = node.get('storage_used_mb') or 0
        max_storage = node.get('max_storage_mb') or 0
        latency = node.get('base_latency_ms') or '?'
        
        label = (
            f"{_status_dot(node['status'])}  "
            f"{node['node_id']}  "
            f"{node['url']}  "
            f"Storage: {storage_used:.1f}/{max_storage} MB  "
            f"Latency: {latency} ms"
        )
        tree.add(label)

    console.print(
        Panel(
            tree,
            title=f"{TITLE} — Cluster",
            subtitle=f"{online}/{total} nodes online   {url}",
            border_style="cyan",
            box=box.ROUNDED,
            padding=(1, 2),
        )
    )


# ── UPLOAD ──────────────────────────────────────────────────────────


@app.command()
def upload(
    file_path: Path = typer.Argument(..., exists=True, readable=True),
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    url = base_url or _base_url()
    file_path = file_path.resolve()
    size = file_path.stat().st_size
    name = file_path.name

    if size == 0:
        console.print(f"{ERR} File is empty")
        raise typer.Exit(1)

    console.print(f"Uploading {name} ({_fmt_size(size)})")

    with Progress(
        SpinnerColumn(),
        TextColumn("{task.description}"),
        BarColumn(),
        DownloadColumn(),
        TransferSpeedColumn(),
        TimeRemainingColumn(),
        console=console,
        transient=True,
    ) as progress:
        task = progress.add_task("Sending", total=size)
        data = file_path.read_bytes()
        progress.update(task, completed=size, description="Processing")

        try:
            with httpx.Client(base_url=url, timeout=300) as c:
                r = c.post("/upload", files={"file": (name, data)})
                r.raise_for_status()
        except Exception:
            console.print(f"{ERR} Upload failed")
            raise typer.Exit(1)

    file_id = r.json()["file_id"]

    console.print(
        Panel(
            f"{OK}\n\n"
            f"File ID: {file_id}\n"
            f"Name:    {name}\n"
            f"Size:    {_fmt_size(size)}",
            title=f"{TITLE} — Upload",
            border_style="green",
            box=box.ROUNDED,
            padding=(1, 2),
        )
    )


# ── DOWNLOAD ────────────────────────────────────────────────────────


@app.command()
def download(
    file_id: str = typer.Argument(..., help="File ID (full UUID), partial ID, or row # from ls"),
    output: Optional[str] = typer.Option(None, "--output", "-o"),
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    """Download a file from the distributed storage."""
    url = base_url or _base_url()
    resolved_id = _resolve_file_id(file_id, url)

    console.print(f"Downloading {file_id}")

    try:
        with httpx.Client(base_url=url, timeout=300) as c:
            info = c.get(f"/files/{resolved_id}")
            if info.status_code == 404:
                console.print(f"{ERR} File not found")
                raise typer.Exit(1)

            meta = info.json()
            filename = meta.get("filename") or resolved_id
            expected = meta.get("original_size", 0)

            with Progress(
                SpinnerColumn(),
                TextColumn("{task.description}"),
                BarColumn(),
                DownloadColumn(),
                TransferSpeedColumn(),
                TimeRemainingColumn(),
                console=console,
                transient=True,
            ) as progress:
                task = progress.add_task("Fetching", total=expected or None)

                r = c.get(f"/download/{resolved_id}")
                r.raise_for_status()
                data = r.content

                progress.update(task, completed=len(data), description="Done")

    except Exception:
        console.print(f"{ERR} Download failed")
        raise typer.Exit(1)

    out = Path(output) if output else Path(filename)

    if out.exists():
        if not typer.confirm(f"{out} exists. Overwrite?"):
            raise typer.Exit(0)

    out.write_bytes(data)

    console.print(
        Panel(
            f"{OK}\n\n"
            f"Saved to: {out}\n"
            f"Size:     {_fmt_size(len(data))}",
            title=f"{TITLE} — Download",
            border_style="green",
            box=box.ROUNDED,
            padding=(1, 2),
        )
    )


# ── LIST FILES ──────────────────────────────────────────────────────


@app.command(name="ls")
def list_files(
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    url = base_url or _base_url()

    try:
        with httpx.Client(base_url=url, timeout=15) as c:
            r = c.get("/files")
            r.raise_for_status()
    except Exception:
        console.print(f"{ERR} Cannot connect to controller")
        raise typer.Exit(1)

    data = r.json()
    files = data["files"]

    if not files:
        console.print("No files uploaded")
        return

    table = Table(
        title=f"{TITLE} — Files",
        box=box.SIMPLE_HEAVY,
        header_style="bold cyan",
    )

    table.add_column("#", justify="right", width=4)
    table.add_column("ID", style="cyan")
    table.add_column("Name")
    table.add_column("Size", justify="right")
    table.add_column("Chunks", justify="center")
    table.add_column("EC", justify="center")
    table.add_column("Created")

    for i, f in enumerate(files, 1):
        table.add_row(
            str(i),
            f["file_id"][:8],
            f.get("filename", ""),
            _fmt_size(f.get("original_size", 0)),
            str(f.get("total_chunks", 0)),
            f"K={f.get('K')}/N={f.get('N')}",
            f.get("created_at", "")[:19].replace("T", " "),
        )

    console.print(table)
    console.print(f"\n{data['total']} file(s) total")
    console.print("[dim]Tip: Use row # or partial ID with info/download/delete commands[/dim]")


# ── INFO ────────────────────────────────────────────────────────────


def _resolve_file_id(file_id_or_index: str, base_url: str) -> str:
    """Resolve file ID from index number or partial/full UUID."""
    # If it's a number, treat as index
    if file_id_or_index.isdigit():
        idx = int(file_id_or_index) - 1
        try:
            with httpx.Client(base_url=base_url, timeout=15) as c:
                r = c.get("/files")
                r.raise_for_status()
                files = r.json()["files"]
                if idx < 0 or idx >= len(files):
                    console.print(f"{ERR} Index out of range (1-{len(files)})")
                    raise typer.Exit(1)
                return files[idx]["file_id"]
        except Exception as e:
            console.print(f"{ERR} Cannot resolve file index: {e}")
            raise typer.Exit(1)
    
    # If it's a partial UUID (< 36 chars), try to match
    if len(file_id_or_index) < 36:
        try:
            with httpx.Client(base_url=base_url, timeout=15) as c:
                r = c.get("/files")
                r.raise_for_status()
                files = r.json()["files"]
                matches = [f for f in files if f["file_id"].startswith(file_id_or_index)]
                if len(matches) == 0:
                    console.print(f"{ERR} No file found matching '{file_id_or_index}'")
                    raise typer.Exit(1)
                if len(matches) > 1:
                    console.print(f"{ERR} Ambiguous ID - {len(matches)} files match '{file_id_or_index}'")
                    raise typer.Exit(1)
                return matches[0]["file_id"]
        except httpx.HTTPError as e:
            console.print(f"{ERR} Cannot resolve file ID: {e}")
            raise typer.Exit(1)
    
    # Full UUID
    return file_id_or_index


@app.command()
def info(
    file_id: str = typer.Argument(..., help="File ID (full UUID), partial ID, or row # from ls"),
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    """Show detailed information about a file."""
    url = base_url or _base_url()
    resolved_id = _resolve_file_id(file_id, url)

    try:
        with httpx.Client(base_url=url, timeout=15) as c:
            r = c.get(f"/files/{resolved_id}")
            if r.status_code == 404:
                console.print(f"{ERR} File not found")
                raise typer.Exit(1)
            r.raise_for_status()
    except httpx.HTTPError:
        console.print(f"{ERR} Cannot retrieve file info")
        raise typer.Exit(1)

    f = r.json()

    tree = Tree(f.get("filename") or file_id)
    tree.add(f"File ID: {f['file_id']}")
    tree.add(f"Size: {_fmt_size(f.get('original_size',0))}")
    tree.add(f"Compressed: {_fmt_size(f.get('compressed_size',0))}")
    tree.add(f"SHA-256: {f.get('file_hash','?')}")
    tree.add(f"K={f.get('K')}  N={f.get('N')}")
    tree.add(f"Groups: {f.get('group_count')}")
    tree.add(f"Chunks: {f.get('total_chunks')}")
    tree.add(f"Created: {f.get('created_at','')[:19].replace('T',' ')}")

    console.print(
        Panel(
            tree,
            title=f"{TITLE} — File Details",
            border_style="cyan",
            box=box.ROUNDED,
            padding=(1, 2),
        )
    )


# ── DELETE ──────────────────────────────────────────────────────────


@app.command()
def delete(
    file_id: str = typer.Argument(..., help="File ID (full UUID), partial ID, or row # from ls"),
    force: bool = typer.Option(False, "--force", "-f"),
    base_url: Optional[str] = typer.Option(None, "--base-url", "-u"),
):
    """Delete a file from the distributed storage."""
    url = base_url or _base_url()
    resolved_id = _resolve_file_id(file_id, url)

    if not force:
        if not typer.confirm(f"Delete file {file_id}?"):
            raise typer.Exit(0)

    try:
        with httpx.Client(base_url=url, timeout=15) as c:
            r = c.delete(f"/files/{resolved_id}")
            if r.status_code == 404:
                console.print(f"{ERR} File not found")
                raise typer.Exit(1)
            r.raise_for_status()
    except Exception:
        console.print(f"{ERR} Delete failed")
        raise typer.Exit(1)

    console.print(
        Panel(
            f"{OK}\n\nDeleted file {file_id}",
            title=f"{TITLE} — Delete",
            border_style="red",
            box=box.ROUNDED,
            padding=(1, 2),
        )
    )