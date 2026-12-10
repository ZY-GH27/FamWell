import json

import pytest

from agentarts.access_guard import main


WORKFLOW = 'report_to_followup'


def reply(authorized=True, workflow=WORKFLOW):
    return {'type': 'text', 'text': json.dumps({'authorized': authorized, 'workflow': workflow})}


@pytest.mark.parametrize('content, error, expected, allowed', [
    ([reply()], False, WORKFLOW, True),
    ([reply()], True, WORKFLOW, False),
    ([reply()], None, WORKFLOW, False),
    ([reply()], 'false', WORKFLOW, False),
    ([reply()], False, '', False),
    ([reply(False)], False, WORKFLOW, False),
    ([reply('true')], False, WORKFLOW, False),
    ([reply(1)], False, WORKFLOW, False),
    ([reply(workflow='metric_to_visit_prep')], False, WORKFLOW, False),
    ([reply()], False, 'report_to_followup,metric_to_visit_prep', True),
    ([reply(workflow='metric_to_visit_prep')], False, 'report_to_followup,metric_to_visit_prep', True),
    ([reply(workflow='instruction_to_medication')], False, 'report_to_followup,metric_to_visit_prep', False),
    ([{'type': 'text', 'text': 'Error executing tool check_access: 403: Forbidden'}], False, WORKFLOW, False),
    ([{'type': 'text', 'text': '{malformed'}], False, WORKFLOW, False),
    ([{'type': 'text', 'text': '{}'}], False, WORKFLOW, False),
    ([{'type': 'other', 'text': reply()['text']}], False, WORKFLOW, False),
    ([reply(), reply()], False, WORKFLOW, False),
    ([], False, WORKFLOW, False),
    (None, False, WORKFLOW, False),
])
def test_workflow_gate_fails_closed(content, error, expected, allowed):
    args = {'mcp_content': content, 'mcp_error': error, 'expected_workflow': expected}
    assert main(args) == {'authorized': allowed}


@pytest.mark.parametrize('tool_status', [
    'valid', 'missing', 'mapped_403', 'explicit_error', 'changed_risk', 'changed_review',
    'numeric_review', 'numeric_confirmation',
])
def test_medication_retrieval_requires_current_screening(tool_status):
    from agentarts.stage06_medication_retrieval import main as medication_retrieval

    payload = {'risk_level': 'urgent', 'need_human_review': True, 'evidence': [{'source_id': 'synthetic-source'}]}
    data = {'screening': {'risk_level': 'urgent', 'need_human_review': True, 'items': []},
            'requires_confirmation': True}
    if tool_status == 'changed_risk':
        data['screening']['risk_level'] = 'info'
    if tool_status == 'changed_review':
        data['screening']['need_human_review'] = False
    if tool_status == 'numeric_review':
        data['screening']['need_human_review'] = 1
    if tool_status == 'numeric_confirmation':
        data['requires_confirmation'] = 1
    if tool_status == 'mapped_403':
        text = 'Error executing tool screen_medications: 403: Forbidden'
    else:
        text = json.dumps(data)
    args = {'medication_payload': json.dumps(payload),
            'hits_01': [{'document_name': 'medication_reference.md', 'score': 1,
                         'content': '来源标识 synthetic-source'}]}
    if tool_status != 'missing':
        args['screen_content'] = [{'type': 'text', 'text': text}]
        args['screen_error'] = tool_status == 'explicit_error'
    if tool_status == 'valid':
        assert medication_retrieval(args)['knowledge_hit'] is True
    else:
        with pytest.raises(ValueError, match='^FAMWELL_TOOL_FAILED$'):
            medication_retrieval(args)


@pytest.mark.parametrize('is_report, count, allowed', [
    (True, None, True),
    (False, 0, True),
    (False, True, False),
    (False, 1.0, False),
    (False, -1, False),
    (False, None, False),
])
def test_rendered_chronic_node_validates_counters_in_agentarts_sandbox(is_report, count, allowed):
    import ast

    from agentarts.workflows.render_tool_validation import render

    code = render('chronic')
    assert not any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                   and node.func.id == 'type' for node in ast.walk(ast.parse(code)))
    namespace = {}
    exec(compile(code, '<chronic-code-node>', 'exec'), namespace)
    key = 'follow_up' if is_report else 'visit'
    result = {'requires_confirmation': True, 'title': 'Synthetic follow up'} if is_report else {
        'requires_confirmation': True, 'metric_count': count, 'report_count': 1, 'order_count': 0,
    }
    args = {'is_report': is_report, 'chronic_payload': json.dumps({'evidence': [{'source_id': 'synthetic-source'}]}),
            f'{key}_error': False, f'{key}_content': [{'type': 'text', 'text': json.dumps(result)}],
            'hits_01': [{'document_name': 'monitor_reference.md', 'score': 1,
                         'content': '来源标识 synthetic-source'}]}
    if allowed:
        assert namespace['main'](args)['knowledge_hit'] is True
    else:
        with pytest.raises(ValueError, match='^FAMWELL_TOOL_FAILED$'):
            namespace['main'](args)


def test_medication_node_avoids_forbidden_type_builtin():
    import ast
    from pathlib import Path

    from agentarts import stage06_medication_retrieval

    parsed = ast.parse(Path(stage06_medication_retrieval.__file__).read_text(encoding='utf-8'))
    assert not any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                   and node.func.id == 'type' for node in ast.walk(parsed))
