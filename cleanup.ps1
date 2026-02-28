#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Clean up FS-Lite runtime state and caches.

.DESCRIPTION
    Stops all running controller and node processes, removes storage
    directories and database files, and clears Python cache.

.PARAMETER Force
    Skip confirmation prompt.

.EXAMPLE
    .\cleanup.ps1
    Clean with confirmation prompts.

.EXAMPLE
    .\cleanup.ps1 -Force
    Clean without prompts (force mode).
#>

param(
    [switch]$Force
)

$ErrorActionPreference = "SilentlyContinue"

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "  FS-Lite Cleanup Script" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""

# Confirm if not in force mode
if (-not $Force) {
    $response = Read-Host "This will stop all processes and delete storage/. Continue? (y/n)"
    if ($response -ne 'y' -and $response -ne 'Y') {
        Write-Host "Aborted." -ForegroundColor Yellow
        exit 0
    }
}

Write-Host "[1/4] Stopping controller and node processes..." -ForegroundColor Yellow

# Kill processes on ports 9000, 8001-8004
$ports = @(9000, 8001, 8002, 8003, 8004)
$stopped = 0

foreach ($port in $ports) {
    $connections = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($connections) {
        $processIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($processId in $processIds) {
            try {
                Stop-Process -Id $processId -Force -ErrorAction Stop
                $stopped++
            } catch {
                # Ignore errors
            }
        }
    }
}

if ($stopped -gt 0) {
    Write-Host "  + Stopped $stopped process(es)" -ForegroundColor Green
} else {
    Write-Host "  + No running processes found" -ForegroundColor Green
}

Start-Sleep -Seconds 1

Write-Host "[2/4] Removing storage directories..." -ForegroundColor Yellow

if (Test-Path "storage") {
    Remove-Item -Recurse -Force "storage"
    Write-Host "  + Removed storage/" -ForegroundColor Green
} else {
    Write-Host "  + storage/ does not exist" -ForegroundColor Green
}

Write-Host "[3/4] Removing database files..." -ForegroundColor Yellow

$dbFiles = Get-ChildItem -Path . -Filter "*.db" -Recurse
if ($dbFiles.Count -gt 0) {
    $dbFiles | Remove-Item -Force
    Write-Host "  + Removed $($dbFiles.Count) database file(s)" -ForegroundColor Green
} else {
    Write-Host "  + No database files found" -ForegroundColor Green
}

Write-Host "[4/4] Clearing Python cache..." -ForegroundColor Yellow

$pycacheDirs = Get-ChildItem -Path . -Directory -Filter "__pycache__" -Recurse
if ($pycacheDirs.Count -gt 0) {
    $pycacheDirs | Remove-Item -Recurse -Force
    Write-Host "  + Removed $($pycacheDirs.Count) __pycache__ director(ies)" -ForegroundColor Green
} else {
    Write-Host "  + No __pycache__ directories found" -ForegroundColor Green
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "  Cleanup Complete!" -ForegroundColor Green
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "The system is now in a clean state." -ForegroundColor White
Write-Host ""
Write-Host "To restart the cluster:" -ForegroundColor White
Write-Host "  1. Start the cluster: .\start.ps1" -ForegroundColor Gray
Write-Host "  2. Check status: uv run python -m cli status" -ForegroundColor Gray
Write-Host ""
