"""Produce a bounded explanation. No free text or personally identifying data reaches AgentArts."""
from uuid import uuid4

from agent_tools.drug_normalize import products, public_product
from agent_tools.drug_screen import REVIEW_COPY
from app.core.security import ApiError
from app.reports.agent import invoke, validate_result

QUESTION_COPY = '涉及加量、停药、换药或其他用药决定，请联系医生或药师确认后再使用。'


def explain(settings, screening, drug_id, has_question=False):
    evidence = public_product(drug_id, products()[drug_id])['evidence']
    references = {evidence['source_id']: evidence}
    for item in screening['items']:
        support = item['evidence']
        references[support['source_id']] = support
    human = screening['need_human_review'] or has_question
    result = dict(summary=QUESTION_COPY if has_question else '已整理用药安全初筛。',
                  findings=[item['message'] for item in screening['items']], evidence=list(references.values()),
                  actions=[REVIEW_COPY] if human else [], risk_level=screening['risk_level'],
                  uncertainties=screening['uncertainties'], need_human_review=human, trace_id=str(uuid4()))
    if has_question:
        return result
    if settings.medication_agent_mode == 'disabled':
        raise ApiError(70001)
    if settings.medication_agent_mode == 'local':
        return result
    payload = {key: result[key] for key in ('trace_id', 'risk_level', 'need_human_review', 'evidence')}
    payload['allowed'] = dict(summary=[result['summary']], findings=result['findings'], actions=result['actions'],
                              uncertainties=result['uncertainties'])
    api_key = settings.medication_agent_api_key.get_secret_value() or None
    raw = invoke(settings, payload, input_name='medication_payload', runtime_name=settings.medication_agent_runtime_name,
                 mode=settings.medication_agent_mode, api_key=api_key)
    validated = validate_result(raw, payload)
    if validated['actions'] != result['actions']:
        raise ApiError(70004)
    return validated
