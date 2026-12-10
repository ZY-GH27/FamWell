"""AgentArts parent code node for two verified specialist results.

Inputs are the two specialist result strings and their original backend payloads.
The school backend still owns retries and partial completion.
"""
import json


RISK_ORDER = ('info', 'attention', 'urgent', 'emergency')
LIST_FIELDS = ('findings', 'actions', 'uncertainties')


def read_object(raw):
    if not isinstance(raw, str) or len(raw) > 64000:
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    return value


def validate(raw_result, raw_payload):
    result = read_object(raw_result)
    payload = read_object(raw_payload)
    allowed = payload['allowed']
    if (result['trace_id'] != payload['trace_id']
            or result['risk_level'] != payload['risk_level']
            or result['need_human_review'] is not payload['need_human_review']
            or result['risk_level'] not in RISK_ORDER
            or not isinstance(result['need_human_review'], bool)
            or result['summary'] not in allowed['summary']):
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    for field in LIST_FIELDS:
        items = result[field]
        if not isinstance(items, list) or not all(isinstance(item, str) for item in items):
            raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
        if sorted(items) != sorted(allowed[field]):
            raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    evidence = result['evidence']
    if not isinstance(evidence, list) or not evidence or len(evidence) != len(payload['evidence']):
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    source_ids = {entry['source_id'] for entry in evidence}
    if len(source_ids) != len(evidence) or any(entry not in payload['evidence'] for entry in evidence):
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    return result


def main(args: dict) -> dict:
    primary = validate(args['primary_result'], args['primary_payload'])
    chronic = validate(args['chronic_result'], args['chronic_payload'])
    if primary['trace_id'] != chronic['trace_id'] or 'emergency' in (primary['risk_level'], chronic['risk_level']):
        raise ValueError('FAMWELL_INVALID_SPECIALIST_RESULT')
    results = (primary, chronic)
    levels = {item['risk_level'] for item in results}
    level = max(levels, key=RISK_ORDER.index)
    conflict = len(levels) > 1
    combined = {field: list(dict.fromkeys(value for item in results for value in item[field])) for field in LIST_FIELDS}
    evidence = {entry['source_id']: entry for item in results for entry in item['evidence']}
    if conflict:
        combined['uncertainties'].append('专科规则风险等级不同，已按较高等级展示，需人工复核。')
    review_action = '请向医生或药师核对结果。'
    if (conflict or level == 'urgent') and review_action not in combined['actions']:
        combined['actions'].append(review_action)
    combined.update(summary=primary['summary'] + ' ' + chronic['summary'], evidence=list(evidence.values()),
                    risk_level=level, need_human_review=conflict or any(item['need_human_review'] for item in results),
                    trace_id=primary['trace_id'])
    return {'result': json.dumps(combined, ensure_ascii=False)}
