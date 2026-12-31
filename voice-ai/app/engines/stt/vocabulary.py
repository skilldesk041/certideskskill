"""Hindi, English, and Hinglish fee-domain vocabulary hints and safe normalization."""

from __future__ import annotations

import re
import unicodedata

DEFAULT_FEE_VOCABULARY_HINTS: tuple[str, ...] = (
    "pending fees",
    "admission",
    "installment",
    "payment",
    "receipt",
    "due date",
    "course name",
    "rupees",
    "INR",
    "baaki fees",
    "kisht",
    "rasheed",
    "tariq",
    "admission fee",
    "tuition fee",
    "UPI",
    "callback",
)

_WHITESPACE_RE = re.compile(r"\s+")

LANGUAGE_MODES: dict[str, str | None] = {
    "auto": None,
    "en": "en",
    "hi": "hi",
    "hinglish": "hi",
}


def build_initial_prompt(
    language_mode: str = "auto",
    extra_hints: list[str] | None = None,
) -> str:
    """Build a concise vocabulary hint prompt for Whisper-family STT models."""
    hints = list(DEFAULT_FEE_VOCABULARY_HINTS)
    if extra_hints:
        hints.extend(h.strip() for h in extra_hints if h.strip())
    # Deduplicate preserving order
    unique_hints = list(dict.fromkeys(hints))
    if language_mode == "en":
        prefix = "Institute fee reminder conversation in English:"
    elif language_mode == "hi":
        prefix = "संस्थान फीस अनुस्मारक बातचीत हिंदी और अंग्रेजी में:"
    else:
        prefix = "CertiDesk institute fee reminder in Hindi, English, and Hinglish:"
    return f"{prefix} {', '.join(unique_hints)}."


def normalize_transcript_text(raw_text: str) -> str:
    """Unicode NFC + whitespace normalization only. Never translates or alters meaning."""
    nfc = unicodedata.normalize("NFC", raw_text)
    return _WHITESPACE_RE.sub(" ", nfc).strip()


def resolve_language_hint(language_mode: str | None) -> str | None:
    if not language_mode:
        return None
    normalized = language_mode.strip().lower()
    if normalized in LANGUAGE_MODES:
        return LANGUAGE_MODES[normalized]
    return normalized
