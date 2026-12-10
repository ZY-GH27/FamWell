"""Check the exact source coverage returned by the AgentArts medication knowledge nodes."""
import json


SOURCE_MARKER = '来源标识 '


def verify_tool(args: dict, payload: dict) -> None:
    content = args.get('screen_content')
    if args.get('screen_error') is not False or not isinstance(content, list) or len(content) != 1:
        raise ValueError('FAMWELL_TOOL_FAILED')
    item = content[0]
    text = item.get('text') if isinstance(item, dict) and item.get('type') == 'text' else None
    if not isinstance(text, str) or len(text) > 65536:
        raise ValueError('FAMWELL_TOOL_FAILED')
    try:
        data = json.loads(text)
    except ValueError:
        raise ValueError('FAMWELL_TOOL_FAILED') from None
    screening = data.get('screening') if isinstance(data, dict) else None
    if (not isinstance(screening, dict) or not isinstance(data.get('requires_confirmation'), bool)
            or not isinstance(screening.get('items'), list)
            or screening.get('risk_level') != payload['risk_level']
            or not isinstance(screening.get('need_human_review'), bool)
            or screening['need_human_review'] is not payload['need_human_review']):
        raise ValueError('FAMWELL_TOOL_FAILED')


def main(args: dict) -> dict:
    payload = json.loads(args['medication_payload'])
    verify_tool(args, payload)
    required = {entry['source_id'] for entry in payload['evidence']}
    matched = set()
    for name, hits in args.items():
        if not name.startswith('hits_'):
            continue
        for hit in hits or []:
            if hit.get('document_name') != 'medication_reference.md' or (hit.get('score') or 0) <= 0:
                continue
            for line in (hit.get('content') or '').splitlines():
                marker, sep, source_id = line.strip().partition(SOURCE_MARKER)
                if sep and not marker and source_id in required:
                    matched.add(source_id)
    return {
        'knowledge_hit': bool(required) and matched == required,
        'retrieved_source_ids': json.dumps(sorted(matched)),
        'result': '',
    }
