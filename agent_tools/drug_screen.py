"""Deterministic, explicitly scoped medication rules shared by HTTP, MCP and the backend."""
from functools import lru_cache
from pathlib import Path
import re

import yaml

from agent_tools.drug_normalize import canonical, catalog, evidence, products

REVIEW_COPY = '请联系医生或药师确认后再使用'


@lru_cache
def rules():
    return yaml.safe_load((Path(__file__).parent / 'rules/medication_safety.yaml').read_text(encoding='utf-8-sig'))


@lru_cache
def allergy_aliases():
    aliases = {canonical(name): {ingredient} for ingredient, names in catalog()['ingredients'].items()
               for name in (ingredient, *names)}
    for product in products().values():
        for name in (product['brand_name'], product['generic_name'], *product['aliases']):
            aliases.setdefault(canonical(name), set()).update(product['ingredients'])
    return aliases


def allergy_ingredients(entries):
    known, unverified = set(), False
    for entry in entries:
        for part in re.split(r'[,，、;；/\n]+', entry.strip()):
            term = canonical(re.sub(r'^对|过敏(?:史)?$', '', part.strip(), flags=re.I))
            if not term:
                continue
            hits = allergy_aliases().get(term)
            if hits:
                known.update(hits)
            else:
                unverified = True
    return known, unverified


def drug_screen(drug_id: str, active_drug_ids: list[str], allergies: list[str],
                special_populations: list[str]) -> dict:
    """Use selected catalogue identifiers and declared facts. Returns a bounded preliminary screen."""
    dictionary = products()
    if drug_id not in dictionary or any(key not in dictionary for key in active_drug_ids):
        raise ValueError('Unknown drug identifier')
    drug = dictionary[drug_id]
    ingredients = set(drug['ingredients'])
    current = {ingredient for key in active_drug_ids for ingredient in dictionary[key]['ingredients']}
    source = drug['source']
    reference = evidence(source, drug['section'], '说明书记载该药品的有效成分。')
    allergies, unverified = allergy_ingredients(allergies)
    findings = []

    def add(kind, level, message, support):
        findings.append(dict(type=kind, level=level, message=message, evidence=support,
                             need_human_review=level != 'notice'))

    if ingredients & allergies:
        add('allergy', 'blocked', '已登记过敏成分与所选药品成分一致。', reference)
    if ingredients & current:
        add('duplicate', 'consult', '疗程重叠的已确认医嘱中发现相同有效成分。', reference)
    for interaction in rules()['interaction_pairs']:
        first, second = interaction['ingredients']
        if (first in ingredients and second in current) or (second in ingredients and first in current):
            add('interaction', interaction['level'], f'{first}与{second}命中已登记相互作用规则。',
                evidence(interaction['source'], interaction['section'], interaction['excerpt']))
    for population, caption in rules()['populations'].items():
        if population in special_populations:
            add('special_population', 'notice', f'已登记{caption}，可请医生或药师核对适用性。',
                evidence(source, catalog()['sources'][source].get('population_section', '8'),
                         '说明书提供特定人群用药信息，适用性应由专业人员确认。'))
    if unverified:
        add('unverified_allergy', 'consult', '有未能标准化的过敏记录，请让医生或药师核对。', reference)
    blocked = any(item['level'] == 'blocked' for item in findings)
    human = any(item['need_human_review'] for item in findings)
    return dict(rule_version=rules()['version'], items=findings, blocked=blocked, need_human_review=human,
                risk_level='urgent' if blocked else 'attention' if findings else 'info',
                uncertainties=['初筛仅覆盖已登记药品与规则。'])
