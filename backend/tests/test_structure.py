"""Application resources must not be shared across instances or restarts."""

from fastapi.testclient import TestClient

from sample_backend.main import create_app


def test_separate_apps_have_isolated_event_streams():
    with TestClient(create_app()) as a, TestClient(create_app()) as b:
        for client, expected in [(a, 1), (b, 1), (a, 2)]:
            with client.websocket_connect("/ws/events") as socket:
                event = socket.receive_json()
                assert event["event"] == "system.connected"
                assert event["sequence"] == expected
