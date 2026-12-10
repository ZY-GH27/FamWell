"""Generate the AgentArts medication source index from the rule and catalogue registry."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agent_tools.drug_normalize import catalog, evidence, products, public_product
from agent_tools.drug_screen import rules

OUTPUT = ROOT / 'agentarts/knowledge/medication_reference.md'


def render():
    references = {}
    for drug_id, item in products().items():
        presentation = public_product(drug_id, item)['evidence']
        references[presentation['source_id']] = presentation
        population = evidence(item['source'], catalog()['sources'][item['source']].get('population_section', '8'),
                              '说明书提供特定人群用药信息，适用性应由专业人员确认。')
        references[population['source_id']] = population
    for pair in rules()['interaction_pairs']:
        reference = evidence(pair['source'], pair['section'], pair['excerpt'])
        references[reference['source_id']] = reference
    blocks = ['# 用药说明书来源索引', '本索引来自已登记的公开说明书和用药初筛规则。']
    for reference in references.values():
        blocks.append('\n'.join((f"## {reference['title']} | {reference['section']}",
                                 f"来源标识 {reference['source_id']}",
                                 reference['excerpt'], reference['url'])))
    return '\n\n'.join(blocks) + '\n'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    output = render()
    if parser.parse_args().check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding='utf-8') != output:
            raise SystemExit('Medication source index is out of date')
        print('Medication source index matches the catalogue and safety rules')
    else:
        OUTPUT.write_text(output, encoding='utf-8', newline='\n')
