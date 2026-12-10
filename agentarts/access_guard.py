"""AgentArts Code node. Allow only an explicit authorization for this workflow."""
import json


def main(args: dict) -> dict:
    denied = {'authorized': False}
    if args.get('mcp_error') is not False:
        return denied
    content = args.get('mcp_content')
    if not isinstance(content, list) or len(content) != 1:
        return denied
    item = content[0]
    if not isinstance(item, dict) or item.get('type') != 'text':
        return denied
    text = item.get('text')
    if not isinstance(text, str) or len(text) > 2048 or not text.lstrip().startswith('{'):
        return denied
    try:
        result = json.loads(text)
    except ValueError:
        return denied
    if not isinstance(result, dict):
        return denied
    expected = args.get('expected_workflow')
    workflow = result.get('workflow')
    if not isinstance(expected, str) or not isinstance(workflow, str) or not workflow:
        return denied
    return {'authorized': workflow in expected.split(',') and result.get('authorized') is True}
