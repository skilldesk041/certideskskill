"""Usage metering protocol for tracking voice AI consumption per institute."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel

from app.core.logging import get_logger

logger = get_logger("voice_ai.metering")


class UsageMetric(BaseModel):
    institute_id: str
    session_id: str
    metric_type: str
    quantity: float
    unit: str
    provider: str = "none"


@runtime_checkable
class UsageMeter(Protocol):
    async def record(self, metric: UsageMetric) -> None: ...


class StructuredLogUsageMeter:
    """Emits structured usage events without incurring database writes in Phase 1."""

    async def record(self, metric: UsageMetric) -> None:
        logger.info("usage_metric", extra={"structured_data": metric.model_dump()})
