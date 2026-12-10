from uuid import uuid4

from agent_tools.monitor_rules import allowed_actions, canonical_unit, source_evidence
from app.core.security import ApiError
from app.reports.agent import invoke, validate_result

EMERGENCY = '立即拨打 120 或前往急诊'


def emergency_result():
    return dict(summary=EMERGENCY, findings=[], evidence=[], actions=[EMERGENCY], risk_level='emergency',
                uncertainties=[], need_human_review=True, trace_id=str(uuid4()), agent_skipped=True)


def explain(settings, metric, trend, risk_alert=None):
    if metric['risk_level'] == 'emergency':
        return emergency_result()
    if settings.monitor_agent_mode == 'disabled':
        raise ApiError(70001)
    risk_level = metric['risk_level']
    findings = [risk_alert['message']] if risk_alert else ['该记录未触发项目监测提醒。']
    unit = canonical_unit(metric['type'], metric['unit']) or metric['unit']
    context = (metric['measurement_condition'] or {}).get('glucose_context') if metric['type'] == 'blood_glucose' else None
    points = [p for p in trend['points'] if (canonical_unit(metric['type'], p['unit']) or p['unit']) == unit
              and p.get('glucose_context') == context]
    if len(points) >= 2:
        first, last = points[0]['value'], points[-1]['value']
        direction = '升高' if last > first else '降低' if last < first else '不变'
        findings.append(f'同单位共 {len(points)} 条记录，末次较首次数值{direction}。')
    key = ('hypertension' if metric['type'].startswith('blood_pressure') else
           'diabetes' if metric['type'] == 'blood_glucose' else 'project_safety')
    evidence = [source_evidence(name) for name in dict.fromkeys(('project_safety', key))]
    result = dict(summary='已按项目规则整理监测记录，不能替代医生判断。', findings=findings,
                  evidence=evidence, actions=allowed_actions(risk_level), risk_level=risk_level,
                  uncertainties=['测量条件及医生给出的目标需另行核对。'],
                  need_human_review=metric['need_human_review'], trace_id=str(uuid4()))
    if settings.monitor_agent_mode == 'local':
        return {**result, 'agent_skipped': True}
    key = settings.monitor_agent_api_key.get_secret_value()
    if not key:
        raise ApiError(70001)
    payload = {name: result[name] for name in ('trace_id', 'risk_level', 'need_human_review', 'evidence')}
    payload['allowed'] = {name: result[name] for name in ('findings', 'actions', 'uncertainties')}
    payload['allowed']['summary'] = [result['summary']]
    raw = invoke(settings, payload, input_name='monitor_payload', runtime_name=settings.monitor_agent_runtime_name,
                 mode='live', api_key=key, timeout_seconds=settings.monitor_agent_timeout_seconds)
    validated = validate_result(raw, payload)
    if validated['actions'] != result['actions']:
        raise ApiError(70004)
    return {**validated, 'agent_skipped': False}
