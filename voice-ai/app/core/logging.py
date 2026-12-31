"""Structured JSON logging with automatic sensitive-data redaction."""

from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

from app.utils.redaction import redact_mapping, redact_string


class RedactingJsonFormatter(logging.Formatter):
    """Formats log records as single-line JSON with PII/secret redaction."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_string(record.getMessage(), max_length=1000),
        }
        extra_data = getattr(record, "structured_data", None)
        if isinstance(extra_data, dict):
            payload["data"] = redact_mapping(extra_data)
        if record.exc_info:
            payload["exception"] = redact_string(self.formatException(record.exc_info), 1500)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(level.upper())

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(RedactingJsonFormatter())

    root.handlers.clear()
    root.addHandler(handler)

    # Keep uvicorn access logs quiet / aligned
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)
