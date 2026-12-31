"""Telephony provider protocol and safe disabled-by-default adapter."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel

from app.core.exceptions import ProviderUnavailableError


class CallDispatchResult(BaseModel):
    call_id: str
    status: str
    provider: str


@runtime_checkable
class TelephonyProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def initiate_outbound_call(
        self,
        *,
        institute_id: str,
        recipient_phone: str,
        session_id: str,
    ) -> CallDispatchResult: ...


class DisabledTelephonyProvider:
    """Explicitly disabled telephony adapter preventing real calls in Phase 1."""

    def __init__(self, configured_name: str = "none", reason: str | None = None) -> None:
        self.name = configured_name
        self._reason = reason or (
            "Outbound telephony is disabled by default until compliance verification completes."
        )

    @property
    def is_available(self) -> bool:
        return False

    async def health_check(self) -> dict[str, object]:
        return {
            "provider": self.name,
            "available": False,
            "outbound_enabled": False,
            "reason": self._reason,
        }

    async def initiate_outbound_call(
        self,
        *,
        institute_id: str,
        recipient_phone: str,
        session_id: str,
    ) -> CallDispatchResult:
        raise ProviderUnavailableError("telephony", self.name, self._reason)
