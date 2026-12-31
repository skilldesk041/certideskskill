"""Firebase ID token verification, dev-session guard, RBAC, and tenant isolation."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import Header, Request, WebSocket

from app.core.config import Settings
from app.core.exceptions import AuthenticationError, AuthorizationError
from app.core.logging import get_logger
from app.models.auth import VOICE_AI_ALLOWED_ROLES, AuthenticatedPrincipal, UserRole

logger = get_logger(__name__)

_firebase_app_initialized = False


def _ensure_firebase_app(settings: Settings) -> bool:
    """Lazily initialize Firebase Admin SDK only when credentials are configured."""
    global _firebase_app_initialized
    if _firebase_app_initialized:
        return True
    if not settings.firebase_credentials_configured:
        return False

    import firebase_admin
    from firebase_admin import credentials

    if not firebase_admin._apps:
        cred = credentials.Certificate(
            {
                "type": "service_account",
                "project_id": settings.firebase_project_id,
                "client_email": settings.firebase_client_email,
                "private_key": settings.firebase_private_key,
            }
        )
        firebase_admin.initialize_app(cred, {"projectId": settings.firebase_project_id})
    _firebase_app_initialized = True
    return True


def create_dev_token(claims: dict[str, Any], secret: str, ttl_seconds: int = 3600) -> str:
    """Create a deterministic HMAC-SHA256 signed token for local development and tests."""
    payload = {**claims, "exp": int(time.time()) + ttl_seconds}
    encoded = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).rstrip(b"=")
    signature = hmac.new(secret.encode("utf-8"), encoded, hashlib.sha256).digest()
    sig_encoded = base64.urlsafe_b64encode(signature).rstrip(b"=")
    return f"dev.{encoded.decode('ascii')}.{sig_encoded.decode('ascii')}"


def _verify_dev_token(token: str, settings: Settings) -> AuthenticatedPrincipal:
    if not settings.voice_ai_dev_auth_enabled or settings.voice_ai_env == "production":
        raise AuthenticationError("DEV_AUTH_DISABLED", "Development token auth is disabled.")
    if not settings.voice_ai_dev_auth_secret:
        raise AuthenticationError("DEV_AUTH_MISCONFIGURED", "Dev auth secret is not configured.")

    parts = token.split(".")
    if len(parts) != 3 or parts[0] != "dev":
        raise AuthenticationError("INVALID_TOKEN", "Malformed development token.")

    encoded_payload, provided_sig = parts[1], parts[2]
    expected_raw = hmac.new(
        settings.voice_ai_dev_auth_secret.encode("utf-8"),
        encoded_payload.encode("ascii"),
        hashlib.sha256,
    ).digest()
    expected_sig = base64.urlsafe_b64encode(expected_raw).rstrip(b"=").decode("ascii")
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AuthenticationError("INVALID_TOKEN", "Invalid development token signature.")

    padding = "=" * (-len(encoded_payload) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(encoded_payload + padding).decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as exc:
        raise AuthenticationError("INVALID_TOKEN", "Corrupted development token payload.") from exc

    exp = payload.get("exp")
    if not isinstance(exp, int) or exp < int(time.time()):
        raise AuthenticationError("TOKEN_EXPIRED", "Development token has expired.")

    return _principal_from_claims(payload, auth_source="dev_token")


def _verify_firebase_token(token: str, settings: Settings) -> AuthenticatedPrincipal:
    if not _ensure_firebase_app(settings):
        raise AuthenticationError(
            "AUTH_PROVIDER_UNAVAILABLE",
            "Firebase Admin SDK credentials are not configured on the Voice AI service.",
        )

    from firebase_admin import auth as firebase_auth

    try:
        decoded: dict[str, Any] = firebase_auth.verify_id_token(token, check_revoked=True)
    except Exception as exc:
        logger.warning("Firebase ID token verification failed: %s", type(exc).__name__)
        raise AuthenticationError("INVALID_TOKEN", "Invalid or revoked Firebase ID token.") from exc

    return _principal_from_claims(decoded, auth_source="firebase")


def _principal_from_claims(
    claims: dict[str, Any],
    auth_source: str,
) -> AuthenticatedPrincipal:
    uid = claims.get("uid") or claims.get("sub")
    raw_role = claims.get("role")
    if not isinstance(uid, str) or not uid.strip():
        raise AuthenticationError("INVALID_CLAIMS", "Token missing subject uid.")
    try:
        role = UserRole(str(raw_role))
    except ValueError as exc:
        raise AuthorizationError("INVALID_ROLE", "Account role is not recognized.") from exc

    if role not in VOICE_AI_ALLOWED_ROLES:
        raise AuthorizationError(
            "FORBIDDEN_ROLE",
            "This role is not authorized to access Voice AI automation.",
        )

    institute_id = claims.get("instituteId") or claims.get("institute_id")
    if role != UserRole.SUPER_ADMIN and (not isinstance(institute_id, str) or not institute_id):
        raise AuthorizationError(
            "INSTITUTE_UNASSIGNED",
            "No institute is associated with this account.",
        )

    raw_permissions = claims.get("permissions")
    permissions = (
        [str(p) for p in raw_permissions if isinstance(p, str)]
        if isinstance(raw_permissions, list)
        else []
    )

    return AuthenticatedPrincipal(
        uid=uid,
        email=claims.get("email") if isinstance(claims.get("email"), str) else None,
        role=role,
        institute_id=institute_id if isinstance(institute_id, str) else None,
        permissions=permissions,
        auth_source=auth_source,
    )


def verify_bearer_token(token: str, settings: Settings) -> AuthenticatedPrincipal:
    cleaned = token.strip()
    if not cleaned:
        raise AuthenticationError("MISSING_TOKEN", "Bearer token is required.")
    if cleaned.startswith("dev."):
        return _verify_dev_token(cleaned, settings)
    return _verify_firebase_token(cleaned, settings)


def extract_bearer_header(authorization: str | None) -> str:
    if not authorization:
        raise AuthenticationError("MISSING_TOKEN", "Authorization header is required.")
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AuthenticationError("INVALID_AUTH_HEADER", "Expected 'Bearer <token>' header.")
    return parts[1].strip()


async def get_current_principal(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedPrincipal:
    settings: Settings = request.app.state.settings
    token = extract_bearer_header(authorization)
    principal = verify_bearer_token(token, settings)
    request.state.principal_uid = principal.uid
    return principal


async def authenticate_websocket(
    websocket: WebSocket,
    settings: Settings,
) -> AuthenticatedPrincipal:
    """Authenticate a WebSocket using Authorization header or `?token=` query parameter."""
    auth_header = websocket.headers.get("authorization")
    if auth_header:
        token = extract_bearer_header(auth_header)
        return verify_bearer_token(token, settings)

    query_token = websocket.query_params.get("token")
    if query_token:
        return verify_bearer_token(query_token, settings)

    raise AuthenticationError("MISSING_TOKEN", "WebSocket authentication token is required.")
