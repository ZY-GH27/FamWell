"""Generate the monitoring knowledge index from the rule evidence registry."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agent_tools.monitor_rules import rules, source_evidence

OUTPUT = ROOT / 'agentarts/knowledge/monitor_reference.md'


def render() -> str:
    blocks = ['# 康护家监测来源索引', '收录监测规则表登记的依据与项目说明。']
    for name in rules()['sources']:
        source = source_evidence(name)
        blocks.append('\n'.join((
            f"## {source['title']}",
            f"来源标识 {source['source_id']}",
            f"章节 {source['section']}",
            source['excerpt'],
            f"出处 {source['url'] or '康护家项目监测规则表'}",
        )))
    return '\n\n'.join(blocks) + '\n'


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    expected = render()
    if args.check:
        if not OUTPUT.is_file() or OUTPUT.read_text(encoding='utf-8') != expected:
            print('监测来源索引需重新生成。', file=sys.stderr)
            return 1
        print(f"监测来源索引一致，共 {len(rules()['sources'])} 项。")
    else:
        OUTPUT.write_text(expected, encoding='utf-8', newline='\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
