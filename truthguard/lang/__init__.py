"""Shared language helpers for number normalisation, grounding checks, and language detection.

Used by Phases 1-4. See AGENTS.md section 6 (Phase 1, tasks 5 and 12).
"""
from __future__ import annotations

import re
from datetime import date

_DEVA_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

_HINDI_WORDS: dict[str, float] = {
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5,
    "छह": 6, "छः": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10,
    "ग्यारह": 11, "बारह": 12, "तेरह": 13, "चौदह": 14, "पंद्रह": 15,
    "सोलह": 16, "सत्रह": 17, "अठारह": 18, "उन्नीस": 19,
    "बीस": 20, "तीस": 30, "चालीस": 40, "पचास": 50,
    "साठ": 60, "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
    "सौ": 100, "हज़ार": 1_000, "हजार": 1_000,
    "लाख": 100_000, "करोड़": 10_000_000, "करोड": 10_000_000,
}

_NUM_PATTERNS = [
    re.compile(
        r"(?:[₹$€£]|Rs\.?\s*|INR\s*|रु\.?\s*|रुपये?\s*)?"
        r"\d{1,3}(?:,\d{2,3})+"
        r"(?:\.\d+)?",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:[₹$€£]|Rs\.?\s*|INR\s*|रु\.?\s*|रुपये?\s*)?"
        r"\d+(?:\.\d+)?"
        r"(?:\s*(?:lakh|crore|k))?",
        re.IGNORECASE,
    ),
]


def normalise_number(text: str) -> float | None:
    text = text.translate(_DEVA_DIGITS).strip()
    # Longest prefix first: "रु" alone would strip only part of "रुपये" and leave "पये 15,000".
    text = re.sub(r"[₹$€£]|Rs\.?\s*|INR\s*|रुपये?\s*|रु\.?\s*", "", text, flags=re.IGNORECASE).strip()
    text_nc = text.replace(",", "")
    try:
        return float(text_nc)
    except ValueError:
        pass
    m = re.fullmatch(r"([\d.]+)\s*[kK]", text_nc)
    if m:
        return float(m.group(1)) * 1_000
    m = re.fullmatch(r"([\d.]+)\s*lakh", text_nc, re.IGNORECASE)
    if m:
        return float(m.group(1)) * 100_000
    m = re.fullmatch(r"([\d.]+)\s*crore", text_nc, re.IGNORECASE)
    if m:
        return float(m.group(1)) * 10_000_000
    return _parse_hindi_words(text)


def _parse_hindi_words(text: str) -> float | None:
    tokens = text.lower().split()
    total = 0.0
    current = 0.0
    matched = False
    for token in tokens:
        v = _HINDI_WORDS.get(token)
        if v is None:
            continue
        matched = True
        if v >= 100:
            current = current * v if current else v
            if v >= 100_000:
                total += current
                current = 0.0
        else:
            current += v
    result = total + current
    return result if matched else None


def numbers_in_text(text: str) -> list[float]:
    """Extract every distinct numeric value present in *text*, normalised."""
    text_norm = text.translate(_DEVA_DIGITS)
    found: set[float] = set()
    for pat in _NUM_PATTERNS:
        for m in pat.finditer(text_norm):
            v = normalise_number(m.group(0))
            if v is not None and v > 0:
                found.add(v)
    tokens = text.split()
    for size in (3, 2, 1):
        for start in range(len(tokens) - size + 1):
            phrase = " ".join(tokens[start : start + size])
            v = _parse_hindi_words(phrase)
            if v is not None and v > 0:
                found.add(v)
    return list(found)


def grounding_check(value_num: float, source_text: str) -> bool:
    """Return True if *value_num* appears in *source_text* in any normalised form."""
    nums = numbers_in_text(source_text)
    return any(abs(n - value_num) < 0.01 for n in nums)


_SUBJECT_STOPWORDS = frozenset("the a an of in for all each per any to and or by with".split())


def subject_words(subject: str | None) -> frozenset[str]:
    """Lower-cased, singular content words: 'Managers' and 'manager' give the same set."""
    words = set()
    for w in re.findall(r"\w+", (subject or "").lower()):
        if w in _SUBJECT_STOPWORDS:
            continue
        if len(w) > 4 and w.endswith("ies"):
            w = w[:-3] + "y"
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        words.add(w)
    return frozenset(words)


def same_subject(a: str | None, b: str | None) -> bool:
    """Do two extracted subjects name the same group? One may be a narrower phrasing of the other
    ('account holder' / 'savings bank account holders'). Two missing subjects also match."""
    wa, wb = subject_words(a), subject_words(b)
    if not wa or not wb:
        return wa == wb
    return wa <= wb or wb <= wa


def detect_language(text: str) -> str:
    """Return 'en', 'hi', or 'mixed' based on script heuristics."""
    devanagari = len(re.findall(r"[ऀ-ॿ]", text))
    latin = len(re.findall(r"[a-zA-Z]", text))
    total = devanagari + latin
    if total == 0:
        return "en"
    ratio = devanagari / total
    if ratio > 0.8:
        return "hi"
    if ratio < 0.2:
        return "en"
    return "mixed"


# ---------------------------------------------------------------------------
# Hindi date helpers
# ---------------------------------------------------------------------------
_HINDI_MONTHS: dict[str, int] = {
    "जनवरी": 1, "फरवरी": 2, "फ़रवरी": 2, "मार्च": 3, "अप्रैल": 4,
    "मई": 5, "जून": 6, "जुलाई": 7, "अगस्त": 8,
    "सितंबर": 9, "सितम्बर": 9, "अक्टूबर": 10, "अक्तूबर": 10,
    "नवंबर": 11, "दिसंबर": 12,
}


def parse_hindi_date(text: str) -> date | None:
    """Parse a date with a Hindi month name, e.g. '15 जनवरी 2024'."""
    text_norm = text.strip().translate(_DEVA_DIGITS)
    for month_name, month_num in _HINDI_MONTHS.items():
        m = re.search(r"(\d{1,2})\s+" + re.escape(month_name) + r"\s+(\d{4})", text_norm)
        if m:
            try:
                return date(int(m.group(2)), month_num, int(m.group(1)))
            except ValueError:
                continue
    return None


# ---------------------------------------------------------------------------
# Devanagari quality check (OCR fallback trigger)
# ---------------------------------------------------------------------------
def is_devanagari_quality_ok(text: str) -> bool:
    """True if text has ≥50% Devanagari alpha chars; False signals legacy-font garbling."""
    devanagari = len(re.findall(r"[ऀ-ॿ]", text))
    alpha = len(re.findall(r"[a-zA-Zऀ-ॿ]", text))
    if alpha == 0:
        return True  # no alphabetic content to judge — not garbled
    return devanagari / alpha >= 0.5
