#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Start the FS-Lite cluster (controller + 4 nodes).

.DESCRIPTION
    Launches 5 background terminals with uvicorn processes:
    - 4 storage nodes on ports 8001-8004
    - 1 controller on port 9000

    Each process runs in a separate PowerShell terminal window.

.EXAMPLE
    .\start.ps1
    Start all services.

.NOTES
    Press Ctrl+C in each terminal window to stop individual services.
    Use cleanup.ps1 to stop all processes at once.
#>

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "  FS-Lite Cluster Startup" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""

# Check if uv is available
try {
    $null = Get-Command uv -ErrorAction Stop
} catch {
    Write-Host "ERROR: uv command not found." -ForegroundColor Red
    Write-Host "Please install uv: https://docs.astral.sh/uv/" -ForegroundColor Yellow
    exit 1
}

# Check if virtual environment exists
if (-not (Test-Path ".venv")) {
    Write-Host "Virtual environment not found. Running 'uv sync'..." -ForegroundColor Yellow
    uv sync
}

Write-Host "Starting storage nodes..." -ForegroundColor Yellow
Write-Host ""

# Start Node 1
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
.\.venv\Scripts\Activate.ps1
`$env:NODE_ID='node_1'
`$env:STORAGE_PATH='storage/node_1'
`$env:BASE_LATENCY_MS='30'
`$env:MAX_STORAGE_MB='500'
uv run uvicorn nodes.main:app --port 8001
"@
Write-Host "  + Started node_1 on port 8001" -ForegroundColor Green
Start-Sleep -Milliseconds 500

# Start Node 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
.\.venv\Scripts\Activate.ps1
`$env:NODE_ID='node_2'
`$env:STORAGE_PATH='storage/node_2'
`$env:BASE_LATENCY_MS='50'
`$env:MAX_STORAGE_MB='500'
uv run uvicorn nodes.main:app --port 8002
"@
Write-Host "  + Started node_2 on port 8002" -ForegroundColor Green
Start-Sleep -Milliseconds 500

# Start Node 3
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
.\.venv\Scripts\Activate.ps1
`$env:NODE_ID='node_3'
`$env:STORAGE_PATH='storage/node_3'
`$env:BASE_LATENCY_MS='70'
`$env:MAX_STORAGE_MB='500'
uv run uvicorn nodes.main:app --port 8003
"@
Write-Host "  + Started node_3 on port 8003" -ForegroundColor Green
Start-Sleep -Milliseconds 500

# Start Node 4
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
.\.venv\Scripts\Activate.ps1
`$env:NODE_ID='node_4'
`$env:STORAGE_PATH='storage/node_4'
`$env:BASE_LATENCY_MS='40'
`$env:MAX_STORAGE_MB='500'
uv run uvicorn nodes.main:app --port 8004
"@
Write-Host "  + Started node_4 on port 8004" -ForegroundColor Green
Start-Sleep -Milliseconds 500

Write-Host ""
Write-Host "Waiting for nodes to initialize..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

Write-Host ""
Write-Host "Starting ground controller..." -ForegroundColor Yellow
Write-Host ""

# Start Controller
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
.\.venv\Scripts\Activate.ps1
`$env:NODES='node_1=http://localhost:8001,node_2=http://localhost:8002,node_3=http://localhost:8003,node_4=http://localhost:8004'
uv run uvicorn controller.main:app --port 9000
"@
Write-Host "  + Started controller on port 9000" -ForegroundColor Green

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "  Cluster Started!" -ForegroundColor Green
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Services running:" -ForegroundColor White
Write-Host "  - Controller:  http://localhost:9000" -ForegroundColor Gray
Write-Host "  - Node 1:      http://localhost:8001" -ForegroundColor Gray
Write-Host "  - Node 2:      http://localhost:8002" -ForegroundColor Gray
Write-Host "  - Node 3:      http://localhost:8003" -ForegroundColor Gray
Write-Host "  - Node 4:      http://localhost:8004" -ForegroundColor Gray
Write-Host ""
Write-Host "Check cluster status:" -ForegroundColor White
Write-Host "  uv run python -m cli status" -ForegroundColor Cyan
Write-Host ""
Write-Host "Upload a file:" -ForegroundColor White
Write-Host "  uv run python -m cli upload FILENAME" -ForegroundColor Cyan
Write-Host ""
Write-Host "To stop all services:" -ForegroundColor White
Write-Host "  .\cleanup.ps1" -ForegroundColor Cyan
Write-Host ""
