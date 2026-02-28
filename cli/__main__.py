"""FS-Lite CLI — Terminal interface for the distributed file system.

Usage:
    uv run python -m cli <command> [options]

Commands:
    status      Show cluster health and node overview
    upload      Upload a file to the cluster
    download    Download a file from the cluster
    ls          List all uploaded files
    info        Show detailed info for a file
    delete      Delete a file from the cluster
"""

import typer

from .commands import app

if __name__ == "__main__":
    app()
