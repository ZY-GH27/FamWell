"""Deterministic intent node for the AgentArts multi-agent controller."""

ROUTES = {
    'report_to_followup': ('famwell-stage06-binding-probe', '报告到复查'),
    'instruction_to_medication': ('famwell-stage06-instruction-medication-draft', '医嘱到服药'),
    'metric_to_visit': ('famwell-stage06-monitor-parent', '监测异常到就诊准备'),
    'chronic_followup': ('famwell-stage06-chronic-draft', '慢病随访'),
}


def match_query(query):
    if not isinstance(query, str) or len(query) > 1024:
        return None
    query = query.strip()
    plain = query.replace(' ', '').replace('→', '到')
    exact = [route for route, labels in ROUTES.items()
             if query in (route, *labels) or plain == labels[1]]
    if exact:
        return exact[0]
    candidates = []
    if '报告' in query and any(word in query for word in ('复查', '解读')):
        candidates.append('report_to_followup')
    if any(word in query for word in ('医嘱', '用药', '服药')):
        candidates.append('instruction_to_medication')
    if any(word in query for word in ('监测', '血压', '血糖', '心率')) and '就诊' in query:
        candidates.append('metric_to_visit')
    if '慢病' in query and any(word in query for word in ('随访', '复查')) and '报告' not in query:
        candidates.append('chronic_followup')
    return candidates[0] if len(candidates) == 1 else None


def main(args: dict) -> dict:
    route = match_query(args.get('query'))
    intents = args.get('intents')
    if route is None or not isinstance(intents, list) or len(intents) > 100:
        return {'intent_id': 1}
    eligible = []
    for intent in intents:
        if isinstance(intent, dict) and intent.get('name') in ROUTES[route]:
            candidate = intent.get('id')
            # The console validates the input field as String. The output must be Integer.
            if (
                isinstance(candidate, str)
                and 1 <= len(candidate) <= 10
                and candidate.isascii()
                and candidate.isdecimal()
            ):
                candidate = int(candidate)
            if type(candidate) is int and candidate >= 2:
                eligible.append(candidate)
    return {'intent_id': eligible[0] if len(eligible) == 1 else 1}
