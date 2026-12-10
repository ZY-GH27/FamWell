"""Verify the Stage 6 console copies and detect incidental edits to earlier drafts."""

import argparse
import json
from copy import deepcopy
from pathlib import Path
from uuid import UUID

from render_import import ROOT, SOURCES

COPIES = {
    'famwell-stage06-instruction-medication-draft': 'famwell-medication-v1',
    'famwell-stage06-metric-visit-draft': 'famwell-monitor-v1',
    'famwell-stage06-chronic-draft': 'famwell-monitor-v1',
}


def read_workflows(paths):
    workflows = {}
    identities = set()
    for path in paths:
        for line in path.read_text(encoding='utf-8-sig').splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get('resource_type') != 'workflow':
                continue
            name = row['resource_name']
            identity = str(UUID(row['resource_id']))
            if (name in workflows or identity in identities or row['schema_version'] != 'V2.0'
                    or any(part['name'] != name or part['id'] != identity
                           for part in (row['dsl'], row['metadata']))):
                raise ValueError('Duplicate or inconsistent workflow record')
            identities.add(identity)
            workflows[name] = row
    return workflows


def graph_for_comparison(row):
    graph = deepcopy(row['dsl'])
    for key in ('id', 'name', 'description', 'icon'):
        graph.pop(key, None)
    graph['nodes'] = {node['id']: node for node in graph['nodes']}
    return graph


def chronic_matches(source, draft):
    # The Python node retains its local argument name. Its external reference follows Start.
    start = source['nodes']['node_start']
    # The editor serializes the built-in query and adds the referenced output schemas.
    query = next(parameter for parameter in start['outputs'] if parameter['name'] == 'query')
    query.pop('field_type')
    query['access_scope'] = 'public'
    next(parameter for parameter in start['outputs'] if parameter['name'] == 'monitor_payload')['name'] = 'chronic_payload'
    next(variable for variable in source['configs']['variables'] if variable['name'] == 'monitor_payload')['name'] = 'chronic_payload'
    source_inputs = source['nodes']['node_monitor_sources']['inputs']
    source_inputs[0]['value']['content']['ref_var_name'] = 'chronic_payload'
    for parameter in source_inputs[1:]:
        reference = parameter['value']['content']
        upstream = source['nodes'][reference['ref_node_id']]['outputs']
        parameter['schema'] = next(field['schema'] for field in upstream if field['name'] == reference['ref_var_name'])
    model = source['nodes']['node_llm']
    model_input = model['inputs'][0]
    model_input.update(name='chronic_payload', description='chronic_payload')
    model_input['value']['content']['ref_var_name'] = 'chronic_payload'
    expected = model['configs']
    actual = draft['nodes']['node_llm']['configs']
    expected['template_content'] = '{{chronic_payload}}'
    expected['system_prompt'] = (ROOT / 'agentarts/prompts/chronic_agent.md').read_text(encoding='utf-8-sig').strip()
    actual['system_prompt'] = actual['system_prompt'].strip()
    # Editing the node adds platform model identity fields and serializes UI defaults.
    actual['model'].pop('model_id', None)
    actual['model'].pop('auth_id', None)
    expected.pop('enable_thinking', None)
    for key, default in (('vision', []), ('safety_barrier', False), ('frequency_penalty', 0)):
        if actual.get(key) == default:
            actual.pop(key, None)
    return expected.get('stream') is False and expected.get('enable_history') is False and source == draft


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', required=True, type=Path)
    parser.add_argument('--after', required=True, type=Path, nargs='+')
    args = parser.parse_args()
    try:
        before = read_workflows([args.before])
        after = read_workflows(args.after)
        original_names = set(SOURCES) | set(SOURCES.values())
        original_ids = {before[name]['resource_id'] for name in original_names}
        results = {}
        for name in sorted(original_names):
            results[name] = all(before[name][key] == after[name][key] for key in ('resource_id', 'dsl'))
        for name, template in COPIES.items():
            source, draft = before[template], after[name]
            source_graph, draft_graph = graph_for_comparison(source), graph_for_comparison(draft)
            graph_matches = (chronic_matches(source_graph, draft_graph) if name.endswith('-chronic-draft')
                             else source_graph == draft_graph)
            results[name] = (draft['resource_id'] not in original_ids and draft['metadata']['status'] == 'draft'
                             and set(source['level2_resources']) == set(draft['level2_resources']) and graph_matches)
    except (AttributeError, KeyError, OSError, StopIteration, TypeError, ValueError):
        parser.exit(1, 'Invalid export: check that the console files cover all eight originals and three independent drafts.\n')
    for name, matches in results.items():
        print(f'{"PASS" if matches else "MISMATCH"} {name}')
    if not all(results.values()):
        parser.exit(1, 'Review workflow IDs and exported configuration before submitting a version.\n')


if __name__ == '__main__':
    main()
