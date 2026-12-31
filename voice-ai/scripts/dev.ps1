# Local development startup script for CertiDesk Voice AI service (Windows PowerShell)
param(
    [int]$Port = 8090
)

$ErrorActionPreference = "Stop"
Set-Location -Path (Split-Path -Parent $PSScriptRoot)

if (-not (Test-Path ".venv")) {
    Write-Host "Creating Python 3.12 virtual environment with uv..."
    uv venv --python 3.12 .venv
}

Write-Host "Starting FastAPI service on http://127.0.0.1:$Port ..."
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port $Port --reload
