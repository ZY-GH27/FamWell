"""Backend-owned routing, specialist contracts and merge policy."""
import json

from app.core.security import ApiError
from app.medication.agent import explain as medication_explain
from app.monitoring.agent import explain as monitor_explain
from app.reports import agent as adapter
from agent_tools.monitor_rules import source_evidence

RANK = ('info', 'attention', 'urgent', 'emergency')
SPECS = {
    'report_agent': ('agentarts_runtime_name', 'agentarts_api_key', 'report_payload'),
    'medication_agent': ('medication_agent_runtime_name', 'medication_agent_api_key', 'medication_payload'),
    'monitor_agent': ('monitor_agent_runtime_name', 'monitor_agent_api_key', 'monitor_payload'),
    'chronic_agent': ('chronic_agent_runtime_name', 'chronic_agent_api_key', 'chronic_payload'),
}


def draft(payload):
    return dict(summary=payload['allowed']['summary'][0], **{
        key: payload['allowed'][key] for key in ('findings', 'actions', 'uncertainties')}, **{
        key: payload[key] for key in ('evidence', 'risk_level', 'need_human_review', 'trace_id')})


def payload_for(result):
    return {**{key: result[key] for key in ('trace_id', 'risk_level', 'need_human_review', 'evidence')},
            'allowed': dict(summary=[result['summary']], **{
                key: result[key] for key in ('findings', 'actions', 'uncertainties')})}


def specialist(settings, name, payload, *, bindings=None, observation=None):
    if settings.orchestration_mode == 'disabled':
        raise ApiError(70001)
    if not payload['evidence']:
        raise ApiError(70003)
    if settings.orchestration_mode == 'local':
        raw = json.dumps(draft(payload), ensure_ascii=False)
    else:
        runtime, key, field = SPECS[name]
        raw = adapter.invoke(settings, payload, input_name=field, runtime_name=getattr(settings, runtime),
                             mode='live', api_key=getattr(settings, key).get_secret_value(),
                             timeout_seconds=settings.orchestration_timeout_seconds, bindings=bindings, observation=observation)
    result = adapter.validate_result(raw, payload)
    if set(result['actions']) != set(payload['allowed']['actions']):
        raise ApiError(70004)
    return {**result, 'agent_skipped': settings.orchestration_mode == 'local'}


def prepare(settings, name, tool, trace_id, workflow):
    if name == 'report_agent':
        data = tool('get_confirmed_report_items')
        history = tool('compute_trend')
        comparable = [item for item in history if item['yoy_change'] is not None]
        if comparable:
            data['allowed']['findings'].append(f'有 {len(comparable)} 项指标具备同期可比记录。')
        else:
            data['allowed']['uncertainties'].append('当前没有可比的同期报告记录。')
        return data
    if name == 'medication_agent':
        data = tool('screen_medications')
        result = medication_explain(settings.model_copy(update={'medication_agent_mode':'local'}),
                                    data['screening'], data['drug_id'])
        if data['requires_confirmation']:
            result['actions'].append('请核对原医嘱，并由本人通过用药页面确认。')
    elif name == 'monitor_agent':
        metric, message = tool('classify_metric')
        series = tool('compute_trend')
        result = monitor_explain(settings.model_copy(update={'monitor_agent_mode':'local'}),
                                 metric, series, {'message': message} if message else None)
    elif name == 'chronic_agent':
        followup = workflow == 'report_to_followup'
        data = tool('create_follow_up_draft' if followup else 'build_visit_package')
        findings = ([f"待确认草稿：{data['title']}。"] if followup else
                    [f"可核对近期报告 {data['report_count']} 份、现行医嘱 {data['order_count']} 条和监测记录 {data['metric_count']} 条。"])
        result = dict(summary='已整理复查准备事项。' if followup else '已整理就诊准备事项。', findings=findings,
                      actions=['请在随访页由本人确认复查事项。' if followup else '请在就诊资料包页面核对后生成资料。'],
                      evidence=[source_evidence('project_safety')], uncertainties=[], risk_level='info',
                      need_human_review=False)
    else:
        raise ApiError(70004)
    return payload_for({**result, 'trace_id':str(trace_id)})


def merge(results, decision_payloads, trace_id, partial):
    if not all(adapter.result_schema().is_valid(result) for result in results):
        raise ApiError(70004)
    # Failed explanations may not lower a verified rule decision.
    levels = {result['risk_level'] for result in [*results, *decision_payloads]}
    level = max(levels, key=RANK.index)
    conflict = len(levels) > 1
    findings = list(dict.fromkeys(item for result in results for item in result['findings']))
    actions = list(dict.fromkeys(item for result in results for item in result['actions']))
    uncertainties = list(dict.fromkeys(item for result in results for item in result['uncertainties']))
    evidence = {entry['source_id']: entry for result in results for entry in result['evidence']}
    if partial:
        uncertainties.append('部分子任务未完成，详情请查看任务状态。')
    if conflict:
        uncertainties.append('专科规则风险等级不同，已按较高等级展示，需人工复核。')
    if partial or conflict or level == 'urgent':
        review = '请向医生或药师核对结果。'
        if review not in actions:
            actions.append(review)
    combined = dict(summary=' '.join(result['summary'] for result in results), findings=findings, actions=actions,
                    evidence=list(evidence.values()), uncertainties=uncertainties, risk_level=level,
                    need_human_review=partial or conflict or any(item['need_human_review'] for item in decision_payloads),
                    trace_id=str(trace_id), agent_skipped=all(result.get('agent_skipped') is True for result in results))
    if not adapter.result_schema().is_valid(combined):
        raise ApiError(70004)
    return combined
