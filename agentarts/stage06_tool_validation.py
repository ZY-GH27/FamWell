"""Deterministic validation of workstream-scoped MCP responses in AgentArts."""
import json


def tool_reply(args, name, *, min_items=1, max_items=1):
    content = args.get(f'{name}_content')
    if args.get(f'{name}_error') is not False or not isinstance(content, list):
        raise ValueError('FAMWELL_TOOL_FAILED')
    if not min_items <= len(content) <= max_items:
        raise ValueError('FAMWELL_TOOL_FAILED')
    return content


def decode_object(item):
    text = item.get('text') if isinstance(item, dict) and item.get('type') == 'text' else None
    if not isinstance(text, str) or len(text) > 65536:
        raise ValueError('FAMWELL_TOOL_FAILED')
    try:
        result = json.loads(text)
    except ValueError:
        raise ValueError('FAMWELL_TOOL_FAILED') from None
    if not isinstance(result, dict):
        raise ValueError('FAMWELL_TOOL_FAILED')
    return result


def verify_report_tools(args, payload):
    report = decode_object(tool_reply(args, 'items')[0])
    if (report.get('trace_id') != payload.get('trace_id') or report.get('risk_level') != payload.get('risk_level')
            or report.get('need_human_review') is not payload.get('need_human_review')
            or not isinstance(report.get('indicators'), list)):
        raise ValueError('FAMWELL_TOOL_FAILED')
    trend = [decode_object(item) for item in tool_reply(args, 'trend', min_items=0, max_items=500)]
    if any(not isinstance(item.get('indicator'), str) or 'yoy_change' not in item for item in trend):
        raise ValueError('FAMWELL_TOOL_FAILED')


def verify_monitor_tools(args, payload):
    metric = decode_object(tool_reply(args, 'metric', max_items=2)[0])
    if (metric.get('risk_level') != payload.get('risk_level')
            or metric.get('need_human_review') is not payload.get('need_human_review')
            or not isinstance(metric.get('type'), str) or not isinstance(metric.get('unit'), str)):
        raise ValueError('FAMWELL_TOOL_FAILED')
    trend = decode_object(tool_reply(args, 'trend')[0])
    if not isinstance(trend.get('points'), list):
        raise ValueError('FAMWELL_TOOL_FAILED')


def verify_chronic_tools(args, payload):
    route = args.get('is_report')
    if route is True:
        draft = decode_object(tool_reply(args, 'follow_up')[0])
        if draft.get('requires_confirmation') is not True or not isinstance(draft.get('title'), str):
            raise ValueError('FAMWELL_TOOL_FAILED')
    elif route is False:
        visit = decode_object(tool_reply(args, 'visit')[0])
        if visit.get('requires_confirmation') is not True or any(
            not isinstance(visit.get(key), int) or isinstance(visit[key], bool) or visit[key] < 0
            for key in ('metric_count', 'report_count', 'order_count')
        ):
            raise ValueError('FAMWELL_TOOL_FAILED')
    else:
        raise ValueError('FAMWELL_TOOL_FAILED')
