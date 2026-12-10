"""Smoke-test the isolated Stage 6 MCP gateway without printing credentials or bodies."""
import argparse
import os
import ssl
from urllib.parse import urlsplit

import httpx


PATH = '/orchestration/mcp'
SCHOOL_PATH = f'/famwell{PATH}'
BLOCKED = (
    '/tools/mcp', '/ocr/report', '/api/v1/health', '/internal/orchestration/tools/check_access',
    '/orchestration/tools/check_access',
)
TOOLS = {
    'check_access', 'get_member_profile', 'get_confirmed_report_items', 'compute_trend',
    'screen_medications', 'classify_metric', 'create_follow_up_draft', 'build_visit_package',
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check(client, token, path=PATH):
    accept = {'Accept': 'application/json, text/event-stream'}
    authorized = {**accept, 'Authorization': f'Bearer {token}'}
    listing = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list'}

    def post(path, headers, body=listing):
        return client.post(path, headers=headers, json=body)

    prefix = path.removesuffix(PATH)
    blocked = [f'{prefix}{route}' for route in BLOCKED] + [f'{path}/', f'{path}?unexpected=1']
    if not prefix:
        blocked.append('/')
    for route in blocked:
        require(post(route, accept).status_code == 404, f'Unexpected status for blocked route {route}')
    print(f'{len(blocked)} non-MCP paths/variants: HTTP 404')
    require(post(path, accept).status_code == 403, 'Missing bearer was not rejected')
    require(post(path, {**accept, 'Authorization': 'Bearer invalid'}).status_code == 403,
            'Incorrect bearer was not rejected')
    print('Missing and wrong bearer: HTTP 403')

    response = post(path, authorized)
    require(response.status_code == 200, 'Authorized tools/list did not return HTTP 200')
    names = [item['name'] for item in response.json()['result']['tools']]
    require(len(names) == len(TOOLS) and set(names) == TOOLS, 'Tool list does not match Stage 6')
    print(f'Verified TLS + valid bearer tools/list: HTTP 200, exactly {len(TOOLS)} tools')
    response = post(path, authorized, {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call', 'params': {
        'name': 'check_access', 'arguments': {'member_id': '00000000-0000-4000-8000-000000000002'},
    }})
    require(response.status_code == 200 and response.json()['result']['isError'] is True,
            'Tool call without task context did not return an MCP error')
    print('Tool call without task context: MCP isError=true')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Authorized synthetic HTTPS MCP endpoint')
    parser.add_argument('--ca-file', help='Trusted CA for an isolated test deployment')
    args = parser.parse_args()
    try:
        url = urlsplit(args.url)
        if (url.scheme != 'https' or not url.hostname or url.username is not None
                or url.path not in (PATH, SCHOOL_PATH) or url.query or url.fragment):
            raise ValueError
    except ValueError:
        parser.error(f'an HTTPS URL with path {PATH} or {SCHOOL_PATH} and without credentials, query or fragment is required')
    token = os.getenv('ORCHESTRATION_TOOLS_TOKEN', '')
    if len(token) < 32:
        parser.error('inject ORCHESTRATION_TOOLS_TOKEN from secure storage')
    try:
        with httpx.Client(base_url=f'https://{url.netloc}', verify=ssl.create_default_context(cafile=args.ca_file),
                          trust_env=False, follow_redirects=False, timeout=5) as client:
            check(client, token, url.path)
    except (httpx.HTTPError, OSError):
        parser.exit(1, 'MCP smoke failed: HTTPS transport or certificate error\n')
    except (KeyError, TypeError, ValueError):
        parser.exit(1, 'MCP smoke failed: unexpected HTTP status, tool set or protocol response\n')


if __name__ == '__main__':
    main()
