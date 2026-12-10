"""AgentArts code node for the monitoring knowledge source check."""
import json


def main(args: dict) -> dict:
    payload = json.loads(args['monitor_payload'])
    required = {source['source_id'] for source in payload['evidence']}
    matched = set()
    for name, hits in args.items():
        if not name.startswith('hits_'):
            continue
        for hit in hits or []:
            if hit.get('document_name') != 'monitor_reference.md' or (hit.get('score') or 0) <= 0:
                continue
            for line in (hit.get('content') or '').splitlines():
                prefix, marker, source_id = line.strip().partition('来源标识 ')
                if marker and not prefix and source_id in required:
                    matched.add(source_id)
    return {
        'knowledge_hit': bool(required) and matched == required,
        'retrieved_source_ids': json.dumps(sorted(matched)),
        'result': '',
    }
