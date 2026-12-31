"""Shared test fixtures using synthetic records (never real student data)."""

from __future__ import annotations

import pytest
from app.core.config import Settings
from app.core.security import create_dev_token
from app.main import create_app
from fastapi.testclient import TestClient

TEST_DEV_SECRET = "synthetic-local-test-secret-key-32bytes"


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        voice_ai_env="test",
        voice_ai_feature_enabled=False,
        voice_ai_outbound_calling_enabled=False,
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=TEST_DEV_SECRET,
        voice_ai_allowed_origins="http://localhost:3000",
        voice_ai_max_concurrent_sessions=5,
        voice_ai_max_concurrent_sessions_per_institute=2,
        voice_ai_rate_limit_requests=30,
        voice_ai_rate_limit_window_seconds=60,
    )


@pytest.fixture
def client(test_settings: Settings) -> TestClient:
    app = create_app(settings_override=test_settings)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def super_admin_token() -> str:
    return create_dev_token(
        {"uid": "su_test_01", "email": "su@example.test", "role": "super_admin"},
        TEST_DEV_SECRET,
    )


@pytest.fixture
def inst_a_admin_token() -> str:
    return create_dev_token(
        {
            "uid": "adm_a_01",
            "email": "admin-a@example.test",
            "role": "institute_admin",
            "instituteId": "inst_alpha",
        },
        TEST_DEV_SECRET,
    )


@pytest.fixture
def inst_a_staff_token() -> str:
    return create_dev_token(
        {
            "uid": "staff_a_01",
            "email": "staff-a@example.test",
            "role": "staff",
            "instituteId": "inst_alpha",
        },
        TEST_DEV_SECRET,
    )


@pytest.fixture
def inst_b_admin_token() -> str:
    return create_dev_token(
        {
            "uid": "adm_b_01",
            "email": "admin-b@example.test",
            "role": "institute_admin",
            "instituteId": "inst_beta",
        },
        TEST_DEV_SECRET,
    )


@pytest.fixture
def student_token() -> str:
    return create_dev_token(
        {
            "uid": "stu_a_01",
            "email": "student@example.test",
            "role": "student",
            "instituteId": "inst_alpha",
        },
        TEST_DEV_SECRET,
    )
