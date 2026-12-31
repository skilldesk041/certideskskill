"""Phase 10 tests: Control Centre overview, incident deduplication, audit, CSV formula protection."""

from __future__ import annotations

from app.control_centre.service import sanitize_csv_cell
from app.core.config import Settings
from app.core.security import create_dev_token
from app.main import create_app
from fastapi.testclient import TestClient


def test_csv_formula_injection_neutralized() -> None:
    assert sanitize_csv_cell("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert sanitize_csv_cell("+cmd|' /C calc'!A0").startswith("'")
    assert sanitize_csv_cell("@evil").startswith("'")
    assert sanitize_csv_cell("normal value") == "normal value"


def test_control_centre_overview_incidents_audit_and_export() -> None:
    dev_secret = "phase10-dev-secret-key-32-bytes!"
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=dev_secret,
    )
    inst_a = create_dev_token(
        {"uid": "adm_a", "role": "institute_admin", "instituteId": "inst_a"}, dev_secret
    )
    inst_b = create_dev_token(
        {"uid": "adm_b", "role": "institute_admin", "instituteId": "inst_b"}, dev_secret
    )
    ha = {"Authorization": f"Bearer {inst_a}"}
    hb = {"Authorization": f"Bearer {inst_b}"}

    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/control-centre/overview").status_code == 401

        # Create & deduplicate incident
        i1 = client.post(
            "/api/v1/control-centre/incidents",
            headers=ha,
            json={"severity": "high", "service": "stt", "title": "=Provider timeout"},
        )
        assert i1.status_code == 201
        inc_id = i1.json()["data"]["incident_id"]
        assert i1.json()["data"]["occurrence_count"] == 1

        i2 = client.post(
            "/api/v1/control-centre/incidents",
            headers=ha,
            json={"severity": "high", "service": "stt", "title": "=Provider timeout"},
        )
        assert i2.json()["data"]["incident_id"] == inc_id
        assert i2.json()["data"]["occurrence_count"] == 2

        # Cross-tenant modification blocked
        assert (
            client.post(
                f"/api/v1/control-centre/incidents/{inc_id}/status",
                headers=hb,
                json={"status": "resolved"},
            ).status_code
            == 403
        )

        # Resolve incident
        res = client.post(
            f"/api/v1/control-centre/incidents/{inc_id}/status",
            headers=ha,
            json={"status": "resolved", "resolution_notes": "Recovered."},
        )
        assert res.status_code == 200
        assert res.json()["data"]["status"] == "resolved"

        # Overview reflects real state
        overview = client.get(
            "/api/v1/control-centre/overview?date_range=7d&environment=sandbox", headers=ha
        )
        assert overview.status_code == 200
        assert overview.json()["data"]["operations"]["total_incidents"] == 1
        assert overview.json()["data"]["operations"]["open_incidents"] == 0
        assert overview.json()["data"]["operations"]["live_payments_enabled"] is False

        # CSV export neutralizes formula prefix
        csv_res = client.get(
            "/api/v1/control-centre/reports/export?report_type=incidents", headers=ha
        )
        assert csv_res.status_code == 200
        assert "'=Provider timeout" in csv_res.text

        # Audit logs recorded
        audits = client.get("/api/v1/control-centre/audit-logs", headers=ha)
        assert audits.status_code == 200
        assert len(audits.json()["data"]["audit_logs"]) >= 4
