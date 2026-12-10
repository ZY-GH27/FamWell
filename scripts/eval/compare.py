"""Run an auditable synthetic comparison of orchestration, retrieval and history."""
import argparse
from collections import defaultdict
from datetime import datetime
import json
import os
from pathlib import Path
import re
from time import monotonic
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

import yaml

from agent_tools.monitor_rules import assess, quality_check
from app.core.config import get_settings
from app.core.security import ApiError
from app.monitoring.agent import emergency_result
from app.monitoring.schemas import MeasurementCondition
from app.orchestration import pipeline
from app.reports import agent as adapter

ROOT = Path(__file__).resolve().parents[2]
VARIANTS = ('single', 'multi_kb_history', 'multi_no_kb', 'multi_no_history')
SPECIALISTS = ('monitor_agent', 'chronic_agent')


def validate_live_setup(settings, *, baseline_only=False, backend_bound=False):
    if settings.orchestration_platform_tools and not (baseline_only or backend_bound):
        raise ValueError('Direct comparison has no task binding. Run MCP-enabled workflows through the backend task API.')

    if backend_bound and (not settings.orchestration_platform_tools
                          or len(settings.orchestration_context_secret.get_secret_value()) < 32):
        raise ValueError('Backend-bound live mode requires MCP enabled and the configured backend signing secret.')

    names_and_keys = {'EVAL_SINGLE_RUNTIME_NAME': os.environ.get('EVAL_SINGLE_RUNTIME_NAME', ''),
                      'EVAL_SINGLE_API_KEY': os.environ.get('EVAL_SINGLE_API_KEY', '')}
    for name in (() if baseline_only else SPECIALISTS):
        runtime, key, _ = pipeline.SPECS[name]
        names_and_keys[runtime.upper()] = getattr(settings, runtime)
        names_and_keys[key.upper()] = getattr(settings, key).get_secret_value()
    invalid = [name for name, value in names_and_keys.items() if not value.strip() or value.strip() == '__FILL_ME__'
               or (name.endswith('_RUNTIME_NAME') and not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', value))]
    try:
        base = urlsplit(settings.agentarts_base_url)
        valid_origin = (base.scheme == 'https' and base.hostname and base.path in ('', '/')
                        and base.username is None and not base.query and not base.fragment)
        if base.port == 0:
            valid_origin = False
    except ValueError:
        valid_origin = False
    if not valid_origin:
        invalid.append('AGENTARTS_BASE_URL')
    if invalid:
        raise ValueError('Missing or invalid release configuration: ' + ', '.join(invalid))
    runtimes = [value for name, value in names_and_keys.items() if name.endswith('_RUNTIME_NAME')]
    if len(runtimes) != len(set(runtimes)):
        raise ValueError('The baseline, monitoring and chronic workflows require distinct published runtimes.')


def measurement_condition(context, symptomatic):
    # S12 keeps the original fixture label. API and rule inputs use the same enum.
    if context == 'two_hour_post_meal':
        context = 'post_meal'
    return MeasurementCondition(glucose_context=context, symptomatic=symptomatic).model_dump(
        include={'glucose_context', 'symptomatic'})


def run(settings, row, variant, live, *, bound=None, observation=None):
    case, kind, value, unit, context, symptomatic, _, history = row
    trace_id = str(uuid5(NAMESPACE_URL, f'famwell/stage06/{case}'))
    condition = measurement_condition(context, symptomatic)
    if quality_check(kind, value, unit, condition):
        raise ValueError(f'Invalid synthetic measurement: {case}')
    if bound is not None and variant != 'single':
        return bound.run(row, variant, condition, observation)
    safety = assess(kind, value, condition)
    if safety['risk_level'] == 'emergency':
        return {**emergency_result(), 'trace_id': trace_id}
    points = [{'value': x, 'unit': unit, 'glucose_context': condition['glucose_context']} for x in
              ((history if variant != 'multi_no_history' else []) + [value])]
    metric = {'type': kind, 'unit': unit, 'measurement_condition': condition,
              'need_human_review': safety['need_human_review'], 'risk_level': safety['risk_level']}
    tools = {'classify_metric': (metric, safety['message']), 'compute_trend': {'points': points},
             'build_visit_package': {'report_count': 0, 'order_count': 0, 'metric_count': len(points)}}
    if variant == 'single':
        if live:
            raw = adapter.invoke_workflow(settings, {'eval_payload': json.dumps(dict(
                case=case, type=kind, value=value, unit=unit, condition=condition, history=points, trace_id=trace_id))},
                runtime_name=os.environ.get('EVAL_SINGLE_RUNTIME_NAME', ''),
                api_key=os.environ.get('EVAL_SINGLE_API_KEY', ''), timeout=settings.orchestration_timeout_seconds,
                observation=observation, final_reply=True)
            if not isinstance(raw, str) or len(raw) > 64000:
                raise ApiError(70004)
            try:
                return adapter.strict_json(raw)
            except (ValueError, TypeError, RecursionError):
                return {'raw_result': raw, 'error_code': 70004}
        return {'summary': '当前只有单次记录摘要。', 'error': 'single_model_unavailable'}
    decisions, results, failures = [], [], []
    for name in SPECIALISTS:
        payload = pipeline.prepare(settings, name, tools.__getitem__, trace_id, 'metric_to_visit_prep')
        decisions.append(payload)
        if variant == 'multi_no_kb':
            payload = {**payload, 'evidence': []}
        try:
            results.append(pipeline.specialist(settings, name, payload))
        except ApiError as error:
            failures.append(error.code)
    return pipeline.merge(results, decisions, trace_id, bool(failures)) if results else {'error_codes': failures}


def score(output, expected):
    result = output if isinstance(output, dict) else {}
    schema = adapter.result_schema().is_valid(result)
    risk = result.get('risk_level') == expected
    evidence = schema and bool(result['evidence']) if expected != 'emergency' else schema and not result['evidence']
    trend = any('末次较首次' in entry for entry in result.get('findings', []) if isinstance(entry, str))
    return dict(schema=bool(schema), risk=bool(risk), evidence=bool(evidence), trend=trend)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--date', default=datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat())
    parser.add_argument('--live', action='store_true', help='Use the authorized, billed published workflows')
    parser.add_argument('--baseline-only', action='store_true', help='Run only the isolated single-model baseline')
    parser.add_argument('--backend-bound', action='store_true',
                        help='Run specialist arms in the isolated demo backend with normal task authorization and signing')
    parser.add_argument('--specialist-attempts', type=int, choices=(1, 2), default=2,
                        help='Maximum live attempts per specialist in backend-bound evaluation')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.baseline_only and not args.live:
        parser.error('--baseline-only requires --live')
    if args.backend_bound and args.baseline_only:
        parser.error('--backend-bound requires the specialist arms')
    variants = ('single',) if args.baseline_only else VARIANTS
    if args.date != datetime.fromisoformat(args.date).date().isoformat():
        parser.error('--date expects YYYY-MM-DD')
    settings = get_settings().model_copy(update={'orchestration_mode': 'live' if args.live else 'local'})
    if args.live:
        try:
            validate_live_setup(settings, baseline_only=args.baseline_only, backend_bound=args.backend_bound)
        except ValueError as error:
            parser.error(str(error))
    cases = yaml.safe_load((ROOT/'test_data/agentarts/stage06-cases.yaml').read_text(encoding='utf-8'))['cases']
    assert len(cases) == len({row[0] for row in cases}) == 20
    summary = defaultdict(lambda: defaultdict(int))
    sections = []
    bound = None
    try:
        if args.backend_bound:
            from bound import BoundComparison

            bound = BoundComparison(settings, max_attempts=args.specialist_attempts)
            bound.login()
        for row in cases:
            records = []
            for variant in variants:
                started = monotonic()
                attempts = []
                observation = {}
                limit = 2 if args.live and variant == 'single' else 1
                for attempt in range(1, limit + 1):
                    began = monotonic()
                    try:
                        output = run(settings, row, variant, args.live, bound=bound, observation=observation)
                    except ApiError as error:
                        output = {'error_code': error.code}
                        attempts.append({'attempt': attempt, 'duration_ms': round((monotonic() - began) * 1000),
                                         'code': error.code})
                        if attempt < limit and error.code in (70001, 70002):
                            continue
                    else:
                        attempts.append({'attempt': attempt, 'duration_ms': round((monotonic() - began) * 1000)})
                    break
                metrics = score(output, row[-2])
                for name, hit in metrics.items():
                    summary[variant][name] += hit
                records.append({'variant': variant, 'duration_ms': round((monotonic() - started) * 1000),
                                'attempts': attempts, 'observation': observation, 'output': output, 'score': metrics})
            sections.append(f"<details><summary>{row[0]} · 预期 {row[-2]}</summary>\n\n```jsonl\n" +
                            '\n'.join(json.dumps(item, ensure_ascii=False) for item in records) + '\n```\n</details>')
    finally:
        if bound is not None:
            bound.close()
    if args.backend_bound:
        mode = '学校隔离后端签发 MCP 任务绑定与 AgentArts 发布实例' if args.live else '隔离后端本地模式与公开证据库'
    else:
        mode = 'AgentArts 隔离发布实例直调' if args.live else '本地确定性规则与公开证据库'
    baseline_note = ('单模型组调用独立的发布实例。' if args.live else '本地 single 记录为单模型不可用。')
    policy_note = '急症前置对所有组生效。'
    if not args.baseline_only:
        policy_note += '无知识库组验证缺证据时的失败保护，分别记录各专科的 70003，急症仍由规则先行。'
    if args.backend_bound:
        policy_note += ('多 Agent 各组经本进程 ASGI 请求创建真实任务，由正常 worker 同步处理并读取脱敏 Trace。'
                        f'每个专科最多执行 {args.specialist_attempts} 次尝试。')
    lines = [f'# 阶段 6 对照测试 · {args.date}', '',
             f'运行环境为{mode}。固定 20 条合成监测记录，每条执行 {len(variants)} 种配置。',
             baseline_note + policy_note,
             'Schema、预期风险、证据存在性和可比趋势独立计数。', '',
             '| 配置 | Schema | 预期风险 | 证据 | 趋势 |', '|---|---:|---:|---:|---:|']
    for variant in variants:
        lines.append(f'| {variant} | '+' | '.join(f'{summary[variant][key]}/20' for key in ('schema','risk','evidence','trend'))+' |')
    lines.extend(['', '## 原始输出与逐项评分', '', *sections, ''])
    suffix = '_live_single' if args.baseline_only else '_live' if args.live else '_bound_local' if args.backend_bound else ''
    output_path = args.output or ROOT/f'docs/eval/compare_{args.date}{suffix}.md'
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open('w', encoding='utf-8') as output:
        output.write('\n'.join(lines))
    print(f'{len(cases)} cases / {len(cases) * len(variants)} runs -> {output_path}')


if __name__ == '__main__':
    main()
