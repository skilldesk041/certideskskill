# API & WebSocket Contracts

All REST responses follow the CertiDesk envelope:

```json
{ "ok": true, "data": {} }
```

Errors:

```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "Human readable message", "details": {} } }
```

## REST Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Liveness probe, version, environment, feature & outbound flags |
| `GET` | `/ready` | Public | Readiness probe + honest per-provider availability report |
| `GET` | `/api/v1/capabilities` | Public | Phase, allowed session states, provider status, safe config summary |
| `POST` | `/api/v1/sessions` | Bearer | Create diagnostic session (supports `idempotency_key`) |
| `GET` | `/api/v1/sessions/{sessionId}` | Bearer | Fetch session with tenant & ownership enforcement |
| `DELETE` | `/api/v1/sessions/{sessionId}` | Bearer | Cancel active session and clear memory |

## WebSocket Endpoint

`WS /api/v1/voice/stream?session_id=<ID>&token=<BEARER_TOKEN>`

Client events (`WsClientEvent`):
- `ping` — latency measurement (`pong` echo)
- `start` — transitions to `LISTENING` when STT is available; returns `provider_unavailable` in Phase 1
- `audio_chunk` — audio payload stub; returns `provider_unavailable` in Phase 1
- `stop` — transitions session to `COMPLETED` and closes cleanly
- `cancel` — transitions session to `CANCELLED` and closes cleanly

Server events (`WsServerEvent`):
- `connected`
- `pong`
- `state_changed`
- `provider_unavailable`
- `error`
- `session_ended`

## Session State Machine

Valid states: `CREATED`, `CONNECTING`, `CONNECTED`, `LISTENING`, `PROCESSING`, `SPEAKING`, `COMPLETED`, `FAILED`, `CANCELLED`.

Terminal states (`COMPLETED`, `FAILED`, `CANCELLED`) reject all outgoing transitions with HTTP `409 INVALID_STATE_TRANSITION`.
