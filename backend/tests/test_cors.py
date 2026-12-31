"""Which origins may call the API from a browser."""
import importlib

import pytest
from fastapi.testclient import TestClient


def preflight(client, origin):
    return client.options("/api/courses", headers={
        "Origin": origin, "Access-Control-Request-Method": "GET",
    })


@pytest.fixture
def fresh_app(data_dir, monkeypatch):
    def build(**env):
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        import main
        return TestClient(importlib.reload(main).app)
    yield build
    monkeypatch.delenv("EXTENSION_ID", raising=False)
    import main
    importlib.reload(main)


def test_any_extension_is_allowed_when_no_id_is_set(fresh_app, monkeypatch):
    monkeypatch.delenv("EXTENSION_ID", raising=False)
    client = fresh_app()
    assert preflight(client, "chrome-extension://abcdefghijklmnop").status_code == 200


def test_only_our_extension_is_allowed_when_its_id_is_set(fresh_app):
    client = fresh_app(EXTENSION_ID="ourextensionid")
    assert preflight(client, "chrome-extension://ourextensionid").status_code == 200
    assert preflight(client, "chrome-extension://someoneelse").status_code == 400
    assert preflight(client, "chrome-extension://ourextensionid.evil").status_code == 400
