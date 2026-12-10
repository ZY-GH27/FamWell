"""Check the exact source coverage returned by the AgentArts medication knowledge nodes."""
import json


SOURCE_MARKER = '来源标识 '


def main(args: dict) -> dict:
    payload = json.loads(args['medication_payload'])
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
