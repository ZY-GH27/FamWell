"""Verify task declarations in console exports without printing raw DSL."""

import argparse
from copy import deepcopy
from pathlib import Path

from verify_copies import read_workflows

BINDINGS = {'member_id', 'task_context'}
REPORT_TEMPLATE = 'famwell-report-v1-integrated'
TARGETS = {
    'famwell-stage06-report-followup': 'report_payload',
    'famwell-stage06-instruction-medication-draft': 'medication_payload',
    'famwell-stage06-metric-visit-draft': 'monitor_payload',
    'famwell-stage06-chronic-draft': 'chronic_payload',
}


def graph(row, payload=None, updated=False):
    dsl = deepcopy(row['dsl'])
    if not payload:
        return dsl
    # Saving can omit the icon and reserialize the built-in query field.
    dsl.pop('icon', None)
    nodes = {node['id']: node for node in dsl['nodes']}
    if len(nodes) != len(dsl['nodes']):
        raise ValueError('Duplicate node identity')
    dsl['nodes'] = nodes
    start = nodes['node_start']
    outputs = start['outputs']
    query = next(field for field in outputs if field['name'] == 'query')
    if query.get('field_type') == 'input':
        query.pop('field_type')
    if query.get('access_scope') == 'public':
        query.pop('access_scope')
    if not updated:
        return dsl
    bindings = [field for field in outputs if field['name'] in BINDINGS]
    if len(bindings) != 2 or {field['name'] for field in bindings} != BINDINGS or any(
        field['type'] != 'string' or field['required'] is not True or field['source'] != 'user'
        or field.get('reflection') is not False or field['value'].get('default') != '' for field in bindings
    ):
        raise ValueError('Invalid task inputs')
    if sum(field['name'] == payload and field['required'] is True for field in outputs) != 1:
        raise ValueError('Missing specialist payload')
    start['outputs'] = [field for field in outputs if field['name'] not in BINDINGS]
    variables = dsl['configs']['variables']
    bindings = [field for field in variables if field['name'] in BINDINGS]
    if len(bindings) != 2 or {field['name'] for field in bindings} != BINDINGS or any(
        field['type'] != 'string' or field['scope'] != 'request' or field['default_value'] != '' for field in bindings
    ):
        raise ValueError('Invalid task request variables')
    dsl['configs']['variables'] = [field for field in variables if field['name'] not in BINDINGS]
    return dsl


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', required=True, type=Path, nargs='+')
    parser.add_argument('--after', required=True, type=Path, nargs='+')
    args = parser.parse_args()
    try:
        before, after = read_workflows(args.before), read_workflows(args.after)
        if set(before) != set(after) or not TARGETS.keys() <= before.keys():
            raise ValueError('Incomplete export')
    except (KeyError, TypeError, ValueError, OSError):
        parser.error('Missing or inconsistent workflow exports')

    failed = False
    for name in sorted(before):
        old, new = before[name], after[name]
        payload = TARGETS.get(name)
        try:
            valid = (old['resource_id'] == new['resource_id']
                     and old['metadata']['status'] == new['metadata']['status']
                     and (not payload or new['metadata']['status'] == 'draft')
                     and graph(old, payload) == graph(new, payload, updated=True))
            refs_match = set(old['level2_resources']) == set(new['level2_resources'])
            # Saving the restored report draft regenerates its export dependency index.
            if not refs_match and name == 'famwell-stage06-report-followup':
                templates = [set(exports[REPORT_TEMPLATE]['level2_resources']) for exports in (before, after)]
                refs_match = templates[0] == templates[1] == set(new['level2_resources'])
                if refs_match:
                    print(f'INFO {name} export dependencies now match the unchanged report template')
        except (KeyError, TypeError, StopIteration, ValueError):
            valid, refs_match = False, False
        print(f'{"PASS" if valid else "FAIL"} {name} graph')
        if not refs_match:
            print(f'REVIEW {name} referenced resources changed; verify before publish')
        failed |= not (valid and refs_match)
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
