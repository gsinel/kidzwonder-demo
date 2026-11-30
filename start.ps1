# KidzWonder3D Custom Web Player Launcher
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Starting KidzWonder3D Web Player on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
.\.venv\Scripts\python.exe -m uvicorn backend.server:app --host 127.0.0.1 --port 8000
