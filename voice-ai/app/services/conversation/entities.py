"""Deterministic entity extraction and timezone-aware normalization."""

from __future__ import annotations

import calendar
import re
from datetime import UTC, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.models.conversation import ConversationLanguage, ExtractedEntities
from app.services.conversation.intents import detect_language

_MONTH_MAP: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_WEEKDAY_MAP: dict[str, int] = {
    "monday": 0,
    "somwar": 0,
    "tuesday": 1,
    "mangalwar": 1,
    "wednesday": 2,
    "budhwar": 2,
    "thursday": 3,
    "guruwar": 3,
    "friday": 4,
    "shukrawar": 4,
    "saturday": 5,
    "shaniwar": 5,
    "sunday": 6,
    "raviwar": 6,
}

_PAYMENT_METHODS: list[tuple[str, str]] = [
    (r"\b(gpay|google pay)\b", "upi_gpay"),
    (r"\bphonepe\b", "upi_phonepe"),
    (r"\bpaytm\b", "upi_paytm"),
    (r"\bupi\b", "upi"),
    (r"\b(net\s?banking|internet banking)\b", "netbanking"),
    (r"\b(neft|rtgs|imps|bank transfer)\b", "bank_transfer"),
    (r"\b(debit card|credit card|card)\b", "card"),
    (r"\b(cheque|check)\b", "cheque"),
    (r"\b(cash|nagad)\b", "cash"),
]


def resolve_timezone(tz_name: str | None) -> tuple[str, timezone | ZoneInfo]:
    candidate = (tz_name or "Asia/Kolkata").strip() or "Asia/Kolkata"
    try:
        return candidate, ZoneInfo(candidate)
    except ZoneInfoNotFoundError:
        # Windows Python environments may lack tzdata; fallback explicitly for IST.
        if candidate == "Asia/Kolkata":
            return candidate, timezone(timedelta(hours=5, minutes=30), name="IST")
        return "UTC", UTC


def _extract_amount(text: str) -> tuple[float | None, str | None, bool]:
    # Explicit INR marker: ₹5000, Rs. 5,000, INR 2500
    m = re.search(
        r"(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|hazaar|hazar|lakh|lac)?",
        text,
        re.IGNORECASE,
    )
    if m:
        raw_num = float(m.group(1).replace(",", ""))
        suffix = (m.group(2) or "").lower()
        if suffix in ("k", "hazaar", "hazar"):
            raw_num *= 1000
        elif suffix in ("lakh", "lac"):
            raw_num *= 100000
        return round(raw_num, 2), m.group(0).strip(), False

    # Word suffix: 5000 rupees, 5k, 5 hazaar, 2 lakh
    m2 = re.search(
        r"\b(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*(rupees|rupaye|rs\.?|k|hazaar|hazar|lakh|lac|हजार|हज़ार|रुपये|रुपए)\b",
        text,
        re.IGNORECASE,
    )
    if m2:
        raw_num = float(m2.group(1).replace(",", ""))
        suffix = m2.group(2).lower()
        if suffix in ("k", "hazaar", "hazar", "हजार", "हज़ार"):
            raw_num *= 1000
        elif suffix in ("lakh", "lac"):
            raw_num *= 100000
        return round(raw_num, 2), m2.group(0).strip(), False

    # Bare 3-6 digit number near payment/fee context is ambiguous -> confirm!
    m3 = re.search(r"\b(\d{3,6})\b", text)
    if m3 and re.search(r"\b(pay|fee|amount|bhar|de|jama|rupay|rs|₹)\b", text, re.IGNORECASE):
        return float(m3.group(1)), m3.group(1), True

    return None, None, False


def _extract_date(
    text: str,
    now_local: datetime,
) -> tuple[str | None, str | None, str | None, bool]:
    lowered = text.lower()
    today = now_local.date()

    # 1. Explicit ISO YYYY-MM-DD
    m_iso = re.search(r"\b(20\d{2})-(\d{1,2})-(\d{1,2})\b", lowered)
    if m_iso:
        try:
            d = datetime(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))).date()
            return d.isoformat(), None, m_iso.group(0), False
        except ValueError:
            return None, None, m_iso.group(0), True

    # 2. DD/MM/YYYY or DD-MM-YYYY (Indian convention)
    m_dmy = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b", lowered)
    if m_dmy:
        try:
            d = datetime(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1))).date()
            return d.isoformat(), None, m_dmy.group(0), False
        except ValueError:
            return None, None, m_dmy.group(0), True

    # 3. "15 Jan" / "15th January"
    m_txt = re.search(
        r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(" + "|".join(_MONTH_MAP.keys()) + r")\b",
        lowered,
    )
    if m_txt:
        day = int(m_txt.group(1))
        month = _MONTH_MAP[m_txt.group(2)]
        year = today.year
        try:
            candidate = datetime(year, month, day).date()
            if candidate < today:
                candidate = datetime(year + 1, month, day).date()
            return candidate.isoformat(), None, m_txt.group(0), False
        except ValueError:
            return None, None, m_txt.group(0), True

    # 4. Relative dates
    if re.search(r"\b(day after tomorrow|parso|परसों)\b", lowered):
        return (today + timedelta(days=2)).isoformat(), "day_after_tomorrow", "parso", False
    if re.search(r"\b(tomorrow|kal)\b", lowered) or "कल" in lowered:
        # "kal" in Hindi can mean tomorrow or yesterday; flag ambiguity unless future verb present.
        ambiguous = "kal" in lowered and not re.search(
            r"\b(pay|dunga|dungi|bhar|call|karunga|will)\b", lowered
        )
        return (today + timedelta(days=1)).isoformat(), "tomorrow", "tomorrow/kal", ambiguous
    if re.search(r"\b(today|aaj)\b", lowered) or "आज" in lowered:
        return today.isoformat(), "today", "today/aaj", False
    if re.search(r"\b(next week|agle hafte|agle week)\b", lowered) or "अगले हफ्ते" in lowered:
        return (today + timedelta(days=7)).isoformat(), "next_week", "next week", True
    if re.search(r"\b(end of month|month end|mahine ke end|is mahine)\b", lowered):
        last_day = calendar.monthrange(today.year, today.month)[1]
        return (
            datetime(today.year, today.month, last_day).date().isoformat(),
            "end_of_month",
            "end of month",
            True,
        )

    m_in_days = re.search(r"\b(?:in\s+)?(\d{1,2})\s*(?:days|day|din)\b", lowered)
    if m_in_days:
        days = int(m_in_days.group(1))
        return (today + timedelta(days=days)).isoformat(), f"in_{days}_days", m_in_days.group(0), False

    for weekday_name, weekday_idx in _WEEKDAY_MAP.items():
        if re.search(rf"\b{weekday_name}\b", lowered):
            delta = (weekday_idx - today.weekday()) % 7
            if delta == 0:
                delta = 7
            return (today + timedelta(days=delta)).isoformat(), f"next_{weekday_name}", weekday_name, False

    return None, None, None, False


def _extract_callback_time(text: str) -> tuple[str | None, str | None]:
    lowered = text.lower()
    m_time = re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)\b", lowered)
    if m_time:
        hour = int(m_time.group(1))
        minute = int(m_time.group(2) or "0")
        meridiem = m_time.group(3)
        if meridiem == "pm" and hour < 12:
            hour += 12
        elif meridiem == "am" and hour == 12:
            hour = 0
        elif meridiem in ("baje", "बजे") and 1 <= hour <= 7:
            hour += 12
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return f"{hour:02d}:{minute:02d}", m_time.group(0)

    if re.search(r"\b(morning|subah)\b", lowered) or "सुबह" in lowered:
        return "10:00", "morning"
    if re.search(r"\b(afternoon|dopahar)\b", lowered) or "दोपहर" in lowered:
        return "14:00", "afternoon"
    if re.search(r"\b(evening|shaam|sham)\b", lowered) or "शाम" in lowered:
        return "17:00", "evening"
    return None, None


def _extract_payment_method(text: str) -> str | None:
    lowered = text.lower()
    for pat, label in _PAYMENT_METHODS:
        if re.search(pat, lowered):
            return label
    return None


def _extract_dispute_reason(text: str) -> str | None:
    lowered = text.lower()
    if re.search(
        r"\b(dispute|wrong amount|incorrect fee|overcharged|galat fee|galat amount|scholarship)\b",
        lowered,
    ) or any(word in text for word in ("गलत फीस", "ज्यादा फीस", "विवाद", "स्कॉलरशिप")):
        return text.strip()[:240]
    return None


def extract_entities(
    text: str,
    *,
    tz_name: str = "Asia/Kolkata",
    language_hint: ConversationLanguage | None = None,
    reference_now: datetime | None = None,
) -> ExtractedEntities:
    """Extract and normalize entities deterministically while preserving raw utterance text."""
    resolved_tz_name, tz_info = resolve_timezone(tz_name)
    now_local = (reference_now or datetime.now(UTC)).astimezone(tz_info)
    language = detect_language(text, hint=language_hint)

    amount, amount_raw, amount_ambig = _extract_amount(text)
    date_iso, rel_label, date_raw, date_ambig = _extract_date(text, now_local)
    callback_time, callback_raw = _extract_callback_time(text)
    payment_method = _extract_payment_method(text)
    dispute_reason = _extract_dispute_reason(text)

    lowered = text.lower()
    has_promise = bool(
        re.search(
            r"\b(will pay|i'll pay|pay tomorrow|pay on|pay by|promise|kar dunga|kar dungi|"
            r"bhar dunga|bhar dungi|de dunga|de dungi|jama kar dunga)\b",
            lowered,
        )
        or any(phrase in text for phrase in ("पेमेंट कर दूंगा", "भर दूंगा", "दे दूंगा"))
    )

    needs_confirmation = bool(amount_ambig or date_ambig)
    return ExtractedEntities(
        raw_text=text,
        monetary_amount_inr=amount,
        monetary_raw=amount_raw,
        monetary_ambiguous=amount_ambig,
        calendar_date_iso=date_iso,
        relative_date_label=rel_label,
        date_raw=date_raw,
        date_ambiguous=date_ambig,
        preferred_callback_time=callback_time,
        callback_time_raw=callback_raw,
        payment_method=payment_method,
        conversation_language=language,
        has_payment_promise=has_promise,
        payment_promise_note=(text.strip()[:200] if has_promise else None),
        dispute_reason=dispute_reason,
        timezone=resolved_tz_name,
        needs_confirmation=needs_confirmation,
        verified_payment_evidence=False,
    )
