"""Render an AgentArts Code node script without importing local modules in its sandbox."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def render(kind):
    if kind == 'chronic_access':
        original = (ROOT / 'access_guard.py').read_text(encoding='utf-8')
        expected = "return {'authorized': workflow in expected.split(',') and result.get('authorized') is True}"
        if original.count(expected) != 1:
            raise ValueError('Could not locate the authorization return value')
        return original.replace("denied = {'authorized': False}", "denied = {'authorized': False, 'is_report': False}").replace(
            expected, "authorized = workflow in expected.split(',') and result.get('authorized') is True\n"
                      "    return {'authorized': authorized, 'is_report': authorized and workflow == 'report_to_followup'}")
    template = 'monitor' if kind == 'chronic' else kind
    base = (ROOT / f'{template}_retrieval.py').read_text(encoding='utf-8')
    if kind == 'chronic':
        base = base.replace('monitor_payload', 'chronic_payload')
    guards = (ROOT / 'stage06_tool_validation.py').read_text(encoding='utf-8')
    payload = f"    payload = json.loads(args['{kind}_payload'])"
    if base.count(payload) != 1:
        raise ValueError('Could not locate the input validation step')
    guarded = base.replace(payload, f'{payload}\n    verify_{kind}_tools(args, payload)', 1)
    return guards.rstrip() + '\n\n' + guarded


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind', choices=('report', 'monitor', 'chronic', 'chronic_access'))
    print(render(parser.parse_args().kind))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
