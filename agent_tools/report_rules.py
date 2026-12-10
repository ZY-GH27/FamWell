"""Deterministic indicator validation shared by the OCR and report services."""
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
NUMBER = r"[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)"
RANGE = re.compile(rf"({NUMBER})\s*[-–—~～至]\s*({NUMBER})")
BOUND = re.compile(rf"(<=|>=|<|>|≤|≥)\s*({NUMBER})")
CONFIDENCE_THRESHOLD = 0.80


@lru_cache
def config(path):
    return yaml.safe_load((ROOT / path).read_text(encoding="utf-8"))


def normalize(value):
    return unicodedata.normalize("NFKC", value).strip()


@lru_cache
def aliases():
    return {normalize(alias).casefold(): (key, definition)
            for key, definition in config("data/indicators.yaml")["indicators"].items()
            for alias in [definition["name"], *definition["aliases"]]}


def lookup(name):
    return aliases().get(normalize(name).casefold(), (None, None))


def numeric(text):
    if text is None or isinstance(text, bool):
        return None
    text = normalize(str(text))
    if not re.fullmatch(NUMBER, text):
        return None
    value = float(text)
    return value if math.isfinite(value) and abs(value) <= 1e12 else None


def factor(definition, unit):
    if not definition or not unit:
        return None
    unit = normalize(unit)
    if unit == normalize(definition["unit"]):
        return 1
    return {normalize(name): rate for name, rate in definition["conversions"].items()}.get(unit)


def classification(value, reference):
    if value is None or not reference:
        return "unknown"
    text = normalize(reference)
    match = RANGE.fullmatch(text)
    if match:
        low, high = map(numeric, match.groups())
        if low is None or high is None or low > high:
            return "unknown"
        return "low" if value < low else "high" if value > high else "normal"
    match = BOUND.fullmatch(text)
    if not match or (limit := numeric(match[2])) is None:
        return "unknown"
    op = match[1]
    if op.startswith("<") or op == "≤":
        return "high" if value > limit or (value == limit and op == "<") else "normal"
    return "low" if value < limit or (value == limit and op == ">") else "normal"


def quality(name, value, unit, reference, confidence):
    _, definition = lookup(name)
    reasons = []
    if confidence is None:
        reasons.append("confidence_unknown")
    elif confidence < CONFIDENCE_THRESHOLD:
        reasons.append("low_confidence")
    if definition is None:
        reasons.append("unknown_indicator")
    if not unit:
        reasons.append("missing_unit")
    elif definition and factor(definition, unit) is None:
        reasons.append("unit_mismatch")
    if value is None:
        reasons.append("invalid_value")
    if not reference:
        reasons.append("missing_reference_range")
    elif classification(0, reference) == "unknown":
        reasons.append("invalid_reference_range")
    flag = classification(value, reference) if factor(definition, unit) is not None else "unknown"
    return flag, reasons


def report_risk(items, *, chest_pain_with_sweating=False, altered_consciousness=False, symptomatic=False):
    """Report workflow has no contemporaneous symptoms and never assumes their absence/presence."""
    rule = config("rules/report_risk.yaml")
    emergency = chest_pain_with_sweating or altered_consciousness or (symptomatic and any(
        (item["indicator"] == "systolic_bp" and item["normalized_value"] >= rule["systolic_min_mmhg"])
        or (item["indicator"] == "fasting_glucose" and item["normalized_value"] <= rule["glucose_max_mmol_l"])
        for item in items if item["normalized_value"] is not None
    ))
    if emergency:
        return "emergency", True
    affects_review = any(item["flag"] != "normal" for item in items)
    return ("attention", True) if affects_review else ("info", False)
