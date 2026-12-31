"""Standardized API response envelopes matching CertiDesk conventions."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class ApiErrorDetail(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ApiSuccessResponse[T](BaseModel):
    ok: bool = True
    data: T


class ApiErrorResponse(BaseModel):
    ok: bool = False
    error: ApiErrorDetail
