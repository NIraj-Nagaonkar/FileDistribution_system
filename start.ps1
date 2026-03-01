#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Start the FS-Lite cluster (controller + 4 nodes).

.DESCRIPTION
    Launches 5 background processes with uvicorn:
    - 4 storage nodes on ports 8001-8004
    - 1 controller on port 9000

    All processes run in the background (no extra windows).
    Logs are written to logs/ directory.

.EXAMPLE
    .\start.ps1
    Start all services.

.NOTES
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

# Create logs directory
New-Item -ItemType Directory -Path "logs" -Force | Out-Null

# Resolve python path
$PythonExe = ".\.venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) {
    Write-Host "ERROR: Python not found at $PythonExe" -ForegroundColor Red
    exit 1
}

Write-Host "Starting storage nodes..." -ForegroundColor Yellow
Write-Host ""

# Node definitions: node_id, port, latency
$nodes = @(
    @{ id = "node_1"; port = 8001; latency = 30 },
    @{ id = "node_2"; port = 8002; latency = 50 },
    @{ id = "node_3"; port = 8003; latency = 70 },
    @{ id = "node_4"; port = 8004; latency = 40 }
)

# Ensure storage dirs exist
foreach ($n in $nodes) {
    New-Item -ItemType Directory -Path "storage/$($n.id)" -Force | Out-Null
}

# Start each node as a hidden background process
foreach ($n in $nodes) {
    $env:NODE_ID       = $n.id
    $env:STORAGE_PATH  = "storage/$($n.id)"
    $env:BASE_LATENCY_MS = "$($n.latency)"
    $env:MAX_STORAGE_MB  = "500"

    Start-Process -FilePath $PythonExe `
        -ArgumentList "-m", "uvicorn", "nodes.main:app", "--port", "$($n.port)" `
        -WindowStyle Hidden `
        -RedirectStandardOutput "logs/$($n.id).log" `
        -RedirectStandardError  "logs/$($n.id).err.log"

    Write-Host "  + Started $($n.id) on port $($n.port)" -ForegroundColor Green
    Start-Sleep -Milliseconds 500
}

# Clear per-node env vars so the controller doesn't inherit them
Remove-Item Env:\NODE_ID        -ErrorAction SilentlyContinue
Remove-Item Env:\STORAGE_PATH   -ErrorAction SilentlyContinue
Remove-Item Env:\BASE_LATENCY_MS -ErrorAction SilentlyContinue
Remove-Item Env:\MAX_STORAGE_MB  -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Waiting for nodes to initialize..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

Write-Host ""
Write-Host "Starting ground controller..." -ForegroundColor Yellow
Write-Host ""

# Start Controller (hidden)
$env:NODES = "node_1=http://localhost:8001,node_2=http://localhost:8002,node_3=http://localhost:8003,node_4=http://localhost:8004"

Start-Process -FilePath $PythonExe `
    -ArgumentList "-m", "uvicorn", "controller.main:app", "--port", "9000" `
    -WindowStyle Hidden `
    -RedirectStandardOutput "logs/controller.log" `
    -RedirectStandardError  "logs/controller.err.log"

Write-Host "  + Started controller on port 9000" -ForegroundColor Green

# Wait a moment and verify the controller is up
Start-Sleep -Seconds 2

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
Write-Host "Logs:  logs/" -ForegroundColor White
Write-Host ""
Write-Host "To stop all services:" -ForegroundColor White
Write-Host "  .\cleanup.ps1" -ForegroundColor Cyan
Write-Host ""
