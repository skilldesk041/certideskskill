# CertiDesk Voice AI Service (Phase 01 Foundation)

Modular Python FastAPI voice processing service embedded inside the existing **CertiDesk 2.0** Institute Management Software.

> **Status:** Phase 01 Foundation complete. Outbound calling is **disabled by default**. No real phone calls or paid cloud AI providers are active.

## Quick Start (Local Development)

1. Install Python 3.12 (via `uv` or python.org) and create a virtual environment:

```powershell
cd voice-ai
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -e ".[dev]"
```

2. Copy environment template (never commit `.env`):

```powershell
Copy-Item .env.example .env
```

3. Start the FastAPI server:

```powershell
.\scripts\dev.ps1 -Port 8090
```

4. Access the restricted Super Admin Dev Console inside the existing CertiDesk app at:
   `http://localhost:3000/su/voice-ai`

## Quality Gates

```powershell
cd voice-ai
.\.venv\Scripts\ruff.exe check app tests
.\.venv\Scripts\mypy.exe app
.\.venv\Scripts\pytest.exe -v
```

## Documentation

- [Architecture & Roadmap](docs/ARCHITECTURE.md)
- [API & WebSocket Contracts](docs/API_CONTRACTS.md)
- [Security & Calling Safety Model](docs/SECURITY_AND_SAFETY.md)
- [Implementation Progress Tracker](docs/IMPLEMENTATION_PROGRESS.md)
