"""AgentArts published workflow adapter and strict validation against the public contract."""
import asyncio
from functools import lru_cache
import json
from pathlib import Path
import re
from time import monotonic
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from jsonschema import Draft202012Validator
import yaml

from agent_tools.report_rules import config, report_risk
from app.core.contract import load_contract
from app.core.security import ApiError


@lru_cache
def evidence_catalog():
    root = Path(__file__).resolve().parents[3]
    sources = yaml.safe_load((root / 'agentarts/knowledge/evidence.yaml').read_text(encoding='utf-8'))
    return sources


def agent_payload(rows, trends, age_band, trace_id):
    dictionary = config('data/indicators.yaml')['indicators']
    usable = [row for row in rows if row['indicator'] in dictionary and row['normalized_value'] is not None]
    source_ids = {dictionary[row['indicator']]['source'] for row in usable}
    level, human = report_risk([{**row, 'flag': row['corrected']['flag']} for row in rows])
    findings = []
    descriptions = {'high':'该指标高于参考范围', 'low':'该指标低于参考范围',
                    'normal':'该指标位于原报告参考范围内', 'unknown':'未能与原报告参考范围比较'}
    for row in usable:
        output = row['corrected']
        findings.append(f"{output['name']}：{descriptions[output['flag']]}。")
    uncertainty = []
    if any(trend['yoy_change'] is None for trend in trends):
        uncertainty.append('部分指标缺少可比的同期历史记录。')
    if any(row['corrected']['flag'] == 'unknown' for row in rows):
        uncertainty.append('部分指标无法与原报告参考范围比较。')
    if len(usable) != len(rows):
        uncertainty.append('部分指标无法按已核实的单位字典解读。')
    return dict(trace_id=str(trace_id), risk_level=level, need_human_review=human, age_band=age_band,
                indicators=[dict(indicator=row['indicator'], value=row['normalized_value'], unit=row['normalized_unit'],
                                 flag=row['corrected']['flag'], source_id=evidence_catalog()[dictionary[row['indicator']]['source']]['source_id']) for row in usable],
                trends=[{key:trend[key] for key in ('indicator','yoy_change','yoy_percent','consecutive_out_of_range')} for trend in trends],
                evidence=[evidence_catalog()[key] for key in sorted(source_ids)],
                allowed=dict(summary=['已整理人工确认的体检指标与原报告参考范围。'], findings=findings,
                             actions=['保留本次体检报告，复查时供医务人员参考。'] +
                                     (['建议向医生咨询指标变化和复查安排。'] if human else []),
                             uncertainties=uncertainty))


def strict_json(text):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate JSON key')
            result[key] = value
        return result

    def bad_constant(_):
        raise ValueError('non-finite')

    return json.loads(text, object_pairs_hook=unique, parse_constant=bad_constant)


MAX_WORKFLOW_STREAM = 2 * 1024**2


async def workflow_outputs(response, deadline, observation=None, *, final_reply=False, task_bound=False):
    """Read AgentArts' single-JSON data lines until the terminal workflow event."""
    buffer = bytearray()
    consumed = 0
    async for chunk in response.aiter_bytes():
        if monotonic() > deadline:
            raise ApiError(70002)
        consumed += len(chunk)
        if consumed > MAX_WORKFLOW_STREAM:
            raise ApiError(70004)
        buffer.extend(chunk)
        while (end := buffer.find(b'\n')) >= 0:
            line = bytes(buffer[:end]).rstrip(b'\r')
            del buffer[:end + 1]
            if not line.startswith(b'data:'):
                continue
            event = strict_json(line[5:].lstrip())
            if event['event'] in ('exception', 'node_wait'):
                data = event.get('data')
                if (task_bound and event['event'] == 'exception' and isinstance(data, dict)
                        and data.get('error_code') == 'FAMWELL_ACCESS_DENIED'):
                    raise ApiError(20002)
                raise ApiError(70001)
            if event['event'] == 'workflow_finished':
                final = event['data']
                if final['status']['desc'] != 'succeeded' or final['status']['code'] != 1:
                    raise ApiError(70001)
                if observation is not None:
                    usage = final.get('usage')
                    total = usage.get('total_tokens') if isinstance(usage, dict) else None
                    if type(total) is int and 0 <= total <= 2147483647:
                        observation['tokens'] = total
                return final['outputs']['responseContent' if final_reply else 'user_fields']
    raise ApiError(70001)


def invoke_workflow(settings, inputs, *, runtime_name, api_key, timeout, observation=None, final_reply=False):
    base = urlsplit(settings.agentarts_base_url)
    if (base.scheme != 'https' or not base.hostname or base.path not in ('', '/') or base.username
            or base.query or base.fragment or not api_key or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', runtime_name)):
        raise ApiError(70001)
    url = f'https://{base.netloc}/runtimes/{runtime_name}/invocations'
    headers = {'Authorization': f'Bearer {api_key}', 'X-Invoke-Mode': 'published',
               'X-Hw-Agentarts-Session-Id': str(uuid4()), 'Accept': 'text/event-stream'}
    try:
        return asyncio.run(_request_workflow(url, headers, inputs, timeout, observation, final_reply))
    except (TimeoutError, httpx.TimeoutException):
        raise ApiError(70002) from None
    except httpx.HTTPError:
        raise ApiError(70001) from None
    except (KeyError, ValueError, TypeError, RecursionError):
        raise ApiError(70004) from None


async def _request_workflow(url, headers, inputs, timeout, observation, final_reply):
    deadline = monotonic() + timeout
    # HTTPX's per-operation timeouts do not bound the whole SSE stream.
    async with asyncio.timeout(timeout), httpx.AsyncClient(timeout=timeout) as client, client.stream(
        'POST', url, headers=headers, json={'inputs': inputs},
    ) as response:
        response.raise_for_status()
        if response.headers.get('content-type', '').split(';')[0].strip() != 'text/event-stream':
            raise ApiError(70004)
        task_bound = {'member_id', 'task_context'} <= inputs.keys()
        return await workflow_outputs(response, deadline, observation, final_reply=final_reply, task_bound=task_bound)


def invoke(settings, payload, *, input_name='report_payload', runtime_name=None, mode=None, api_key=None,
           timeout_seconds=None, bindings=None, observation=None):
    if (mode or settings.agentarts_mode) != 'live':
        raise ApiError(70001)
    outputs = invoke_workflow(settings, {input_name: json.dumps(payload, ensure_ascii=False), **(bindings or {})},
                              runtime_name=settings.agentarts_runtime_name if runtime_name is None else runtime_name,
                              api_key=settings.agentarts_api_key.get_secret_value() if api_key is None else api_key,
                              timeout=settings.agentarts_timeout_seconds if timeout_seconds is None else timeout_seconds,
                              observation=observation)
    try:
        if outputs['knowledge_hit'] is False:
            raise ApiError(70003)
        if outputs['knowledge_hit'] is not True or not isinstance(outputs['result'], str):
            raise ValueError('invalid output')
        source_ids = strict_json(outputs['retrieved_source_ids'])
        if not isinstance(source_ids, list) or any(not isinstance(item, str) for item in source_ids):
            raise ValueError('invalid retrieval metadata')
        if not {item['source_id'] for item in payload['evidence']} <= set(source_ids):
            raise ApiError(70003)
        return outputs['result']
    except (KeyError, ValueError, TypeError, RecursionError):
        raise ApiError(70004) from None


@lru_cache
def result_schema():
    return Draft202012Validator({'$ref':'#/components/schemas/AgentResult', 'components': load_contract()['components']},
                                format_checker=Draft202012Validator.FORMAT_CHECKER)


def validate_result(text, payload):
    if not payload['evidence']:
        raise ApiError(70003)
    try:
        if not isinstance(text, str) or len(text) > 64000:
            raise ValueError('invalid encoded JSON')
        result = strict_json(text)
        if not result_schema().is_valid(result):
            raise ValueError('result schema mismatch')
        if any(result[key] != payload[key] for key in ('trace_id', 'risk_level', 'need_human_review')):
            raise ValueError('rules mismatch')
        if not result['evidence']:
            raise ApiError(70003)
        sources = [entry['source_id'] for entry in result['evidence']]
        if set(sources) != {entry['source_id'] for entry in payload['evidence']} or len(sources) != len(set(sources)) or any(
            item not in payload['evidence'] for item in result['evidence']
        ):
            raise ValueError('evidence mismatch')
        allowed = payload['allowed']
        if (result['summary'] not in allowed['summary'] or sorted(result['findings']) != sorted(allowed['findings'])
                or sorted(result['uncertainties']) != sorted(allowed['uncertainties'])
                or len(set(result['actions'])) != len(result['actions'])
                or any(action not in allowed['actions'] for action in result['actions'])):
            raise ValueError('unapproved prose')
        return result
    except (ValueError, TypeError, RecursionError):
        raise ApiError(70004) from None
