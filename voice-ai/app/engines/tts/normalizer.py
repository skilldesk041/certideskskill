"""Deterministic multilingual text normalization for Hindi, English, and Hinglish TTS."""

from __future__ import annotations

import re
import unicodedata

from pydantic import BaseModel

_CURRENCY_RE = re.compile(r"(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", re.IGNORECASE)
_ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_DMY_DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।])\s+")
_WHITESPACE_RE = re.compile(r"\s+")

_MONTH_NAMES_EN = {
    1: "January",
    2: "February",
    3: "March",
    4: "April",
    5: "May",
    6: "June",
    7: "July",
    8: "August",
    9: "September",
    10: "October",
    11: "November",
    12: "December",
}

DEFAULT_ABBREVIATIONS: dict[str, str] = {
    "ADCA": "A D C A",
    "CCC": "C C C",
    "DCA": "D C A",
    "O Level": "O Level",
    "NIELIT": "Nee-lit",
    "UPI": "U P I",
    "AI": "A I",
}


class NormalizedSpeechText(BaseModel):
    raw_text: str
    normalized_text: str
    language: str
    contains_financial_value: bool
    extracted_amounts: list[str]
    sentence_count: int


def _normalize_currency(text: str, language: str) -> tuple[str, list[str]]:
    amounts: list[str] = []
    lang = language.lower()
    if lang == "hinglish":
        unit = "rupaye"
    elif lang.startswith("hi"):
        unit = "रुपये"
    else:
        unit = "rupees"

    def _replace(match: re.Match[str]) -> str:
        raw_num = match.group(1)
        clean_num = raw_num.replace(",", "")
        amounts.append(clean_num)
        return f"{clean_num} {unit}"

    return _CURRENCY_RE.sub(_replace, text), amounts


def _normalize_dates(text: str) -> str:
    def _iso_repl(match: re.Match[str]) -> str:
        year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
        month_name = _MONTH_NAMES_EN.get(month)
        if not month_name or not (1 <= day <= 31):
            return match.group(0)
        return f"{day} {month_name} {year}"

    def _dmy_repl(match: re.Match[str]) -> str:
        day, month, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
        month_name = _MONTH_NAMES_EN.get(month)
        if not month_name or not (1 <= day <= 31):
            return match.group(0)
        return f"{day} {month_name} {year}"

    out = _ISO_DATE_RE.sub(_iso_repl, text)
    return _DMY_DATE_RE.sub(_dmy_repl, out)


def _expand_abbreviations(
    text: str,
    custom_map: dict[str, str] | None = None,
) -> str:
    merged = {**DEFAULT_ABBREVIATIONS, **(custom_map or {})}
    out = text
    # Replace longest keys first to avoid partial shadowing
    for term in sorted(merged.keys(), key=len, reverse=True):
        replacement = merged[term]
        pattern = re.compile(rf"\b{re.escape(term)}\b")
        out = pattern.sub(replacement, out)
    return out


def split_sentences(text: str) -> list[str]:
    """Split text into sentences for low-latency sentence-level TTS streaming."""
    cleaned = text.strip()
    if not cleaned:
        return []
    parts = [p.strip() for p in _SENTENCE_SPLIT_RE.split(cleaned) if p.strip()]
    return parts or [cleaned]


def normalize_for_speech(
    raw_text: str,
    *,
    language: str = "hinglish",
    pronunciation_overrides: dict[str, str] | None = None,
) -> NormalizedSpeechText:
    """Normalize text for natural TTS while preserving exact financial values & raw_text."""
    nfc = unicodedata.normalize("NFC", raw_text)
    with_currency, amounts = _normalize_currency(nfc, language)
    with_dates = _normalize_dates(with_currency)
    with_abbrev = _expand_abbreviations(with_dates, pronunciation_overrides)
    final = _WHITESPACE_RE.sub(" ", with_abbrev).strip()
    sentences = split_sentences(final)

    return NormalizedSpeechText(
        raw_text=raw_text,
        normalized_text=final,
        language=language,
        contains_financial_value=len(amounts) > 0,
        extracted_amounts=amounts,
        sentence_count=len(sentences),
    )
