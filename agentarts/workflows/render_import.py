"""Clone one verified AgentArts V2 graph into an explicitly exported Stage 6 target."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import re
from uuid import UUID

SOURCES = {
    'famwell-stage06-report-followup': 'famwell-report-v1-integrated',
    'famwell-stage06-instruction-medication': 'famwell-medication-v1',
    'famwell-stage06-metric-visit': 'famwell-monitor-v1',
    'famwell-stage06-chronic': 'famwell-monitor-v1',
    'famwell-stage06-eval-single': 'famwell-monitor-v1',
}
ROOT = Path(__file__).resolve().parents[2]
WORKFLOW_METADATA = ('id', 'name', 'code', 'description', 'avatar', 'status', 'visibility',
                     'workflow_type', 'is_share', 'defender_enabled')


def exported(path, name):
    records = (json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines() if line.strip())
    matches = [row for row in records if row.get('resource_type') == 'workflow' and row.get('resource_name') == name]
    if len(matches) != 1:
        raise ValueError('Expected exactly one matching workflow in the export')
    data = matches[0]
    if (data['resource_type'] != 'workflow' or data['schema_version'] != 'V2.0' or data['resource_name'] != name
            or data['dsl']['name'] != name or data['metadata']['name'] != name):
        raise ValueError('Export name, type or version mismatch')
    identity = str(UUID(data['resource_id']))
    if data['dsl']['id'] != identity or data['metadata']['id'] != identity:
        raise ValueError('Export workflow ID is inconsistent')
    return data


def baseline(source_graph, target_graph):
    start, model, end = (next(node for node in source_graph['nodes'] if node['type'] == kind)
                         for kind in ('Start', 'LLM', 'End'))
    end['inputs'] = [entry for entry in end['inputs'] if entry['name'] == 'result']
    end['outputs'] = [entry for entry in end['outputs'] if entry['name'] == 'response_content']
    for entry in end['inputs']:
        entry['value']['content'].update(ref_node_id=model['id'], ref_var_name=model['outputs'][0]['name'])
    end['configs']['response_template'] = '{{result}}'
    model['configs']['system_prompt'] = (ROOT/'agentarts/prompts/eval_single.md').read_text(encoding='utf-8')
    model['configs']['enable_history'] = False
    nodes = json.loads(json.dumps([start, model, end], ensure_ascii=False).replace('monitor_payload', 'eval_payload'))
    if {node['id'] for node in nodes} != {node['id'] for node in target_graph['nodes']}:
        raise ValueError('Baseline template must have matching Start, LLM and End node IDs')
    target_graph['configs']['default_model'] = deepcopy(source_graph['configs']['default_model'])
    return {**target_graph, 'nodes': nodes}


def compose(source, target, name):
    if source['resource_id'] == target['resource_id']:
        raise ValueError('Source and target must have distinct IDs')
    graph = deepcopy(source['dsl'])
    graph.update({key: target['dsl'][key] for key in ('id', 'name', 'description')})
    if name.endswith('-chronic'):
        graph = json.loads(json.dumps(graph, ensure_ascii=False).replace('monitor_payload', 'chronic_payload'))
        model = next(node for node in graph['nodes'] if node['type'] == 'LLM')
        model['configs']['system_prompt'] = (ROOT/'agentarts/prompts/chronic_agent.md').read_text(encoding='utf-8-sig')
    if name.endswith('-eval-single'):
        graph = baseline(graph, deepcopy(target['dsl']))
    references = source['level2_resources']
    if not isinstance(references, list) or not all(isinstance(ref, str) and re.fullmatch(r'[\da-f-]{32,36}|maas-[\da-f-]{36}|100', ref) for ref in references):
        raise ValueError('Expected only references to already-existing shared resources')
    if name.endswith('-eval-single'):
        references = [ref for ref in references if ref == '100' or ref.startswith('maas-')]
    metadata = {key: target['metadata'][key] for key in WORKFLOW_METADATA if key in target['metadata']}
    return {**target, 'dsl': graph, 'metadata': metadata, 'level2_resources': references}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target-name', required=True, choices=SOURCES)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--target', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    if args.output.suffix != '.jsonl' or args.output.resolve().is_relative_to(ROOT):
        parser.error('Keep the .jsonl export outside the repository')
    try:
        target = exported(args.target, args.target_name)
        source = exported(args.source, SOURCES[args.target_name])
        payload = compose(source, target, args.target_name)
        with args.output.open('x', encoding='utf-8') as stream:
            stream.write(json.dumps(payload, ensure_ascii=False) + '\n')
    except (AttributeError, KeyError, ValueError, OSError, StopIteration):
        parser.exit(1, 'Export validation failed. Verify the exact workflow names and IDs and use a new output file.\n')
    print(f"Target: {args.target_name} / {target['resource_id']}")


if __name__ == '__main__':
    main()
