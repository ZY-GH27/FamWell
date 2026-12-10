"""Candidate generation from a versioned, bounded reference dictionary."""
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path
import unicodedata
from uuid import NAMESPACE_URL, uuid5

import yaml


@lru_cache
def catalog():
    return yaml.safe_load((Path(__file__).parent / 'data/drugs.yaml').read_text(encoding='utf-8-sig'))


def canonical(text):
    return ''.join(char for char in unicodedata.normalize('NFKC', text).casefold() if char.isalnum())


def evidence(source, section, excerpt):
    entry = catalog()['sources'][source]
    return dict(source_id=str(uuid5(NAMESPACE_URL, entry['url'] + '#' + section)), title=entry['title'], section=section, excerpt=excerpt, url=entry['url'])


@lru_cache
def products():
    return {f"00000000-0000-4000-8000-{entry['code']:012d}": entry for entry in catalog()['products']}


def public_product(drug_id, product):
    fields = ('generic_name', 'brand_name', 'strength', 'dosage_form', 'ingredients')
    return dict(drug_id=drug_id, **{field: product[field] for field in fields}, evidence=evidence(
        product['source'], product['section'], '说明书列出多种规格。' if product['source'] == 'norvasc' else '说明书记载该药品的成分、剂型和规格。',
    ))


def drug_normalize(query: str) -> list[dict]:
    """Return suggestions across all matching strengths. Selection requires a human action."""
    token = canonical(query)
    if not token or len(query) > 100:
        return []
    rows = []
    for drug_id, item in products().items():
        names = [item['generic_name'], item['brand_name'], *item['aliases'], *item['ingredients']]
        for ingredient in item['ingredients']:
            names.extend(catalog()['ingredients'][ingredient])
        score = max(
            (3 if token == name else 2 if len(token) >= 2 and token in name else
             SequenceMatcher(None, token, name).ratio() if len(token) >= 3 else 0)
            for name in map(canonical, [*names, *(name + item['strength'] for name in names)])
        )
        if score >= .70:
            rows.append((score, drug_id, item))
    return [public_product(drug_id, item) for _, drug_id, item in sorted(rows, key=lambda row: (-row[0], row[1]))]
