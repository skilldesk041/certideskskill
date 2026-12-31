"""Tenant-isolated pronunciation dictionary with financial-safety validation."""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from app.core.exceptions import VoiceAIError

_DIGITS_RE = re.compile(r"\d+")


class PronunciationDictionary(BaseModel):
    institute_id: str
    version: int = 1
    entries: dict[str, str] = Field(default_factory=dict)


class PronunciationRegistry:
    """In-memory tenant-isolated pronunciation dictionaries (zero cross-tenant leakage)."""

    def __init__(self) -> None:
        self._dictionaries: dict[str, PronunciationDictionary] = {}

    def get(self, institute_id: str) -> PronunciationDictionary:
        if institute_id not in self._dictionaries:
            self._dictionaries[institute_id] = PronunciationDictionary(institute_id=institute_id)
        return self._dictionaries[institute_id]

    def set_entry(self, institute_id: str, term: str, replacement: str) -> PronunciationDictionary:
        clean_term = term.strip()
        clean_repl = replacement.strip()
        if not clean_term or not clean_repl:
            raise VoiceAIError(400, "INVALID_DICTIONARY_ENTRY", "Term and replacement required.")

        # Hard financial safety invariant: never allow altering digits/amounts
        term_digits = _DIGITS_RE.findall(clean_term)
        repl_digits = _DIGITS_RE.findall(clean_repl)
        if term_digits != repl_digits:
            raise VoiceAIError(
                400,
                "FINANCIAL_MUTATION_BLOCKED",
                "Pronunciation replacements must not alter numeric or financial values.",
            )

        current = self.get(institute_id)
        updated_entries = {**current.entries, clean_term: clean_repl}
        updated = PronunciationDictionary(
            institute_id=institute_id,
            version=current.version + 1,
            entries=updated_entries,
        )
        self._dictionaries[institute_id] = updated
        return updated

    def delete_entry(self, institute_id: str, term: str) -> PronunciationDictionary:
        current = self.get(institute_id)
        if term in current.entries:
            updated_entries = {k: v for k, v in current.entries.items() if k != term}
            updated = PronunciationDictionary(
                institute_id=institute_id,
                version=current.version + 1,
                entries=updated_entries,
            )
            self._dictionaries[institute_id] = updated
            return updated
        return current
