"""Check an AgentArts Stage 6 import against fresh and pre-import console exports."""

import argparse
import json
from pathlib import Path

from render_import import SOURCES, exported


def verify(before: Path, after: Path, expected: Path) -> dict[str, bool]:
    candidates = [json.loads(line) for line in expected.read_text(encoding='utf-8-sig').splitlines() if line.strip()]
    names = [row['resource_name'] for row in candidates if row['resource_type'] == 'workflow']
    if not names or len(set(names)) != len(candidates) or not set(names) <= SOURCES.keys():
        raise ValueError('Expected a package containing only unique Stage 6 workflows')

    results = {}
    for name in sorted(set(SOURCES) | set(SOURCES.values())):
        old = exported(before, name)
        current = exported(after, name)
        desired = exported(expected, name) if name in names else old
        results[name] = (
            old['resource_id'] == current['resource_id'] == desired['resource_id']
            and current['dsl'] == desired['dsl']
        )
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('before', 'after', 'expected'):
        parser.add_argument(f'--{name}', required=True, type=Path)
    args = parser.parse_args()
    try:
        results = verify(args.before, args.after, args.expected)
    except (AttributeError, KeyError, OSError, TypeError, ValueError):
        parser.exit(1, 'Invalid export: check that all eight workflows have unique, consistent names and IDs.\n')
    for name, matches in results.items():
        print(f'{"PASS" if matches else "MISMATCH"} {name}')
    if not all(results.values()):
        parser.exit(1, 'Do not submit or publish: the saved workflows do not match the expected state.\n')


if __name__ == '__main__':
    main()
