from fastapi.testclient import TestClient
import pytest


@pytest.fixture(scope='session')
def agent_tools_client():
    from agent_tools.main import app

    # The MCP session managers cannot restart on the same app instance.
    with TestClient(app, base_url='http://localhost:8100') as client:
        yield client
