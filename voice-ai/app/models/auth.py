"""Authentication and authorization models matching CertiDesk RBAC."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


class UserRole(StrEnum):
    SUPER_ADMIN = "super_admin"
    INSTITUTE_ADMIN = "institute_admin"
    STAFF = "staff"
    STUDENT = "student"


VOICE_AI_ALLOWED_ROLES: frozenset[UserRole] = frozenset(
    {UserRole.SUPER_ADMIN, UserRole.INSTITUTE_ADMIN, UserRole.STAFF}
)


class AuthenticatedPrincipal(BaseModel):
    """Server-verified caller identity extracted from Firebase ID token or dev token."""

    uid: str
    email: str | None = None
    role: UserRole
    institute_id: str | None = None
    permissions: list[str] = Field(default_factory=list)
    auth_source: str = "firebase"

    def is_super_admin(self) -> bool:
        return self.role == UserRole.SUPER_ADMIN

    def can_access_institute(self, target_institute_id: str | None) -> bool:
        if self.is_super_admin():
            return True
        if not self.institute_id or not target_institute_id:
            return False
        return self.institute_id == target_institute_id
