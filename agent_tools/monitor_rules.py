"""Deterministic monitoring quality and risk rules shared by HTTP/MCP and backend tests."""
from functools import lru_cache
from pathlib import Path
from typing import Any
from uuid import UUID, uuid5

import yaml

ROOT = Path(__file__).resolve().parent
EVIDENCE_NAMESPACE = UUID("3d64a02a-3d24-4b8d-b0ed-acab93c516d2")
RISK_ORDER = ("info", "attention", "urgent", "emergency")


@lru_cache
def rules() -> dict[str, Any]:
    return yaml.safe_load((ROOT / "rules/metric_rules.yaml").read_text(encoding="utf-8"))


def source_evidence(name: str) -> dict[str, Any]:
    return {"source_id": str(uuid5(EVIDENCE_NAMESPACE, name)), **rules()["sources"][name]}


def canonical_unit(metric_type: str, unit: str) -> str | None:
    expected = rules()["quality_ranges"].get(metric_type, {}).get("unit")
    if not expected:
        return None
    aliases = rules().get("unit_aliases", {}).get(expected, [])
    return expected if unit.strip() in aliases else None


def quality_check(metric_type: str, value: float, unit: str, condition: dict[str, Any] | None = None) -> list[dict[str, str]]:
    definition = rules()["quality_ranges"].get(metric_type)
    if definition is None:
        return [{"code": "unknown_metric", "message": "不支持的监测指标"}]
    issues: list[dict[str, str]] = []
    if canonical_unit(metric_type, unit) is None:
        issues.append({"code": "unit_mismatch", "message": f"{metric_type} 必须使用 {definition['unit']}，系统不自动换算"})
    if not definition["min"] <= value <= definition["max"]:
        issues.append({"code": "physiologically_impossible", "message": "数值超出规则表定义的可接受范围"})
    if metric_type == "blood_glucose" and canonical_unit(metric_type, unit) and value > definition['max']:
        issues.append({"code": "glucose_mg_dl_suspected", "message": rules()["quality_warnings"]["glucose_mg_dl_suspected"]})
    return issues


def _symptomatic(condition: dict[str, Any] | None) -> bool:
    if not condition:
        return False
    return bool(condition.get("symptomatic") or any(condition.get(key) for key in rules()["risk"]["emergency"]["symptom_fields"]))


def assess(metric_type: str, value: float, condition: dict[str, Any] | None = None,
           *, recent_abnormal_count: int = 0) -> dict[str, Any]:
    config = rules()["risk"]
    if condition and condition.get("chest_pain") and condition.get("sweating"):
        return {"risk_level": "emergency", "need_human_review": True, "rule_id": "emergency.chest_pain_sweating",
                "message": "紧急：请立即拨打 120 或前往急诊"}
    if condition and condition.get("altered_consciousness"):
        return {"risk_level": "emergency", "need_human_review": True, "rule_id": "emergency.altered_consciousness",
                "message": "紧急：请立即拨打 120 或前往急诊"}
    emergency = config["emergency"]
    if metric_type == "blood_pressure_systolic" and value >= emergency["systolic_gte_mmhg"] and _symptomatic(condition):
        return {"risk_level": "emergency", "need_human_review": True, "rule_id": "emergency.systolic_with_symptoms",
                "message": "紧急：请立即拨打 120 或前往急诊"}
    if metric_type == "blood_glucose" and value <= emergency["glucose_lte_mmol_l"] and _symptomatic(condition):
        return {"risk_level": "emergency", "need_human_review": True, "rule_id": "emergency.glucose_with_symptoms",
                "message": "紧急：请立即拨打 120 或前往急诊"}
    if metric_type == "blood_oxygen" and value <= emergency["blood_oxygen_lte_percent"] and _symptomatic(condition):
        return {"risk_level": "emergency", "need_human_review": True, "rule_id": "emergency.oxygen_with_symptoms",
                "message": "紧急：请立即拨打 120 或前往急诊"}

    abnormal = False
    definition = config["single_attention"].get(metric_type, {})
    if "gte" in definition:
        abnormal = value >= definition["gte"]
    if "lte" in definition:
        abnormal = abnormal or value <= definition["lte"]
    if "lt" in definition:
        abnormal = abnormal or value < definition["lt"]
    if "gt" in definition:
        abnormal = abnormal or value > definition["gt"]
    if metric_type == "blood_glucose":
        context = (condition or {}).get("glucose_context")
        abnormal = value <= emergency['glucose_lte_mmol_l'] or (
            context is not None and value >= definition.get(f"{context}_gte", definition["random_gte"]))
    if abnormal and recent_abnormal_count >= config["sustained_min_abnormal"]:
        return {"risk_level": "urgent", "need_human_review": True, "rule_id": "sustained.7d.3",
                "message": "近 7 天内已有至少 3 次同类异常，建议尽快咨询医生"}
    if abnormal:
        return {"risk_level": "attention", "need_human_review": False, "rule_id": f"single.{metric_type}",
                "message": "单次监测异常，建议继续监测并按计划复查"}
    return {"risk_level": "info", "need_human_review": False, "rule_id": "normal", "message": "监测记录已保存"}


def allowed_actions(risk_level: str) -> list[str]:
    if risk_level == "emergency":
        return ["立即拨打 120 或前往急诊"]
    return list(rules()["follow_up_actions"])
