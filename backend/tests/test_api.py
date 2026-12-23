"""Small tests for the public request contract."""

import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient

from sample_backend.main import create_app

app = create_app()


def test_health():
    with TestClient(app) as client:
        response = client.get("/api/health")
        assert response.status_code == 200
        assert response.json() == {
            "status": "ready", "version": app.version, "protocol": 1,
            "project": "sample_backend", "accounts": False,
        }


def test_private_shutdown_is_restricted():
    with TestClient(app) as client:
        assert client.post("/internal/shutdown").status_code == 403


def test_session_required_for_both_transports(monkeypatch):
    monkeypatch.setenv("APP_SESSION_TOKEN", "session")
    headers = {"x-session-token": "session"}
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 401
        assert client.get("/api/health", headers=headers).status_code == 200
        with pytest.raises(WebSocketDisconnect) as rejected:
            with client.websocket_connect("/ws/events"):
                pytest.fail("WebSocket handshake should require a session")
        assert rejected.value.code == 4401

        with client.websocket_connect("/ws/events", headers=headers) as socket:
            assert socket.receive_json()["event"] == "system.connected"
