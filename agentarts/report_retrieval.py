"""Deterministic source check for the AgentArts report workflow Python node."""
import json


SOURCE_MARKER = '来源标识 '


def main(args: dict) -> dict:
    payload = json.loads(args['report_payload'])
    required = {entry['source_id'] for entry in payload['evidence']}
    matched = set()
    context = []
    hits = [hit for name, values in args.items() if name.startswith('hits_') for hit in (values or [])]
    for hit in hits:
        if hit.get('document_name') != 'report_reference.md' or hit.get('score', 0) <= 0:
            continue
        content = hit.get('content') or ''
        if not content:
            continue
        matched_in_hit = set()
        for line in content.splitlines():
            line = line.lstrip()
            if line.startswith(SOURCE_MARKER):
                fields = line[len(SOURCE_MARKER):].split()
                if fields and fields[0] in required:
                    matched_in_hit.add(fields[0])
        if matched_in_hit:
            matched.update(matched_in_hit)
            context.append(content)
    return {
        'knowledge_hit': bool(required) and required <= matched,
        'retrieved_source_ids': json.dumps(sorted(matched)),
        'knowledge_context': '\n\n'.join(context) if required <= matched else '',
    }
