import pytest
from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from fastapi.testclient import TestClient

from python_desktop_runtime.accounts import require_permission
from python_desktop_runtime.application import DesktopPlugin, create_desktop_app
from python_desktop_runtime.storage import DesktopStore


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("APP_SESSION_TOKEN", raising=False)


def runtime(**options):
    return create_desktop_app(project="lab_backend", title="Lab", version="1.0", **options)


def test_projects_are_checked_on_http_and_websocket(tmp_path):
    with TestClient(runtime()) as client:
        headers = {"x-desktop-project": "other_backend"}
        assert client.get("/api/health", headers=headers).status_code == 401
        with pytest.raises(WebSocketDisconnect) as error:
            with client.websocket_connect("/ws/events", headers=headers):
                pytest.fail("wrong project")
        assert error.value.code == 4401
        with client.websocket_connect("/ws/events") as socket:
            data = socket.receive_json()["data"]
            assert data["project"] == "lab_backend" and data["protocol"] == 1
        assert client.post("/api/accounts/login").status_code == 404
        assert not (tmp_path / "desktop.sqlite3").exists()


@pytest.mark.parametrize("statement", ["DELETE FROM desktop_settings", "DROP TABLE desktop_settings"])
def test_storage_persists_and_rolls_back(tmp_path, statement):
    app = runtime(storage=True)
    with TestClient(app):
        store = app.state.store
        store.set("color", {"theme": "墨色"})
        with pytest.raises(ValueError):
            with store.transaction() as db:
                db.execute(statement)
                raise ValueError
        assert store.get("color") == {"theme": "墨色"}
        assert store.get("missing", 123) == 123
    assert DesktopStore(tmp_path / "desktop.sqlite3").get("color") == {"theme": "墨色"}


def test_accounts_and_plugin_permissions(tmp_path):
    router = APIRouter()

    @router.get("/read")
    async def read():
        return {"report": 1}

    @router.get("/write", dependencies=[Depends(require_permission("report.write"))])
    async def write():
        return {}

    @router.websocket("/live")
    async def live(socket: WebSocket):
        await socket.accept()
        await socket.close()

    plugin = DesktopPlugin("reports", router, "report.read")
    app = runtime(plugins=[plugin], accounts=True)
    credentials = {"username": "operator", "password": "test password only!"}
    with TestClient(app) as client:
        app.state.store.create_user(**credentials, permissions=["report.read"])
        assert client.get("/api/health").json()["accounts"] is True
        assert client.get("/api/plugins/reports/read").status_code == 401
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/api/plugins/reports/live"):
                pytest.fail("unauthorized")
        failed = client.post("/api/accounts/login", json={**credentials, "password": "mistyped"})
        assert failed.status_code == 401 and "mistyped" not in failed.text
        response = client.post("/api/accounts/login", json=credentials)
        headers = {"x-user-token": response.json()["token"]}
        assert client.get("/api/accounts/me", headers=headers).json() == {
            "username": "operator", "permissions": ["report.read"]
        }
        assert client.get("/api/plugins/reports/read", headers=headers).json() == {"report": 1}
        assert client.get("/api/plugins/reports/write", headers=headers).status_code == 403
        with client.websocket_connect("/ws/events", headers=headers) as socket:
            assert socket.receive_json()["event"] == "system.connected"
            assert client.post("/api/accounts/logout", headers=headers).status_code == 200
            with pytest.raises(WebSocketDisconnect) as error:
                socket.receive_json()
            assert error.value.code == 4401
        assert client.get("/api/accounts/me", headers=headers).status_code == 401
    assert credentials["password"].encode() not in (tmp_path / "desktop.sqlite3").read_bytes()


def test_plugin_guards_do_not_fall_open_when_accounts_disabled():
    plugin = DesktopPlugin("test", APIRouter(), "test.read")

    @plugin.router.get("/items")
    async def items():
        return []

    with pytest.raises(ValueError, match="duplicate"):
        runtime(plugins=[plugin, plugin])
    with TestClient(runtime(plugins=[plugin])) as client:
        assert client.get("/api/plugins/test/items").status_code == 403


def test_binary_events_preserve_bytes_and_follow_handshake():
    app = runtime()

    @app.post("/api/frame")
    async def frame():
        payload = bytearray(b"\x00\x80\xff\x01")
        await app.state.events.publish_binary(payload)
        payload[0] = 99
        await app.state.events.publish("frame.ready", {})
        return {}

    with TestClient(app) as client, client.websocket_connect("/ws/events") as socket:
        assert socket.receive_json()["event"] == "system.connected"
        assert client.post("/api/frame").status_code == 200
        assert socket.receive_bytes() == b"\x00\x80\xff\x01"
        assert socket.receive_json()["event"] == "frame.ready"


def test_authorization_expiry_and_invalid_login_payload(monkeypatch):
    from python_desktop_runtime import accounts
    from python_desktop_runtime.storage import User

    monkeypatch.setattr(accounts, "SESSION_SECONDS", 0)
    app = runtime(accounts=True)
    with TestClient(app) as client:
        monkeypatch.setattr(app.state.store, "authenticate", lambda *_: User("operator", frozenset()))
        login = "/api/accounts/login"
        assert client.post(login, json={"password": "no-username"}).status_code == 400
        assert client.post(login, json={"password": "P" * 8193}).status_code == 400
        response = client.post(login, json={"username": "operator", "password": "mock"})
        headers = {"x-user-token": response.json()["token"]}
        assert client.get("/api/accounts/me", headers=headers).status_code == 401


def test_login_rate_limit_and_session_header(monkeypatch):
    monkeypatch.setenv("APP_SESSION_TOKEN", "test-session")
    app = runtime(accounts=True)
    with TestClient(app) as client:
        monkeypatch.setattr(app.state.store, "authenticate", lambda *_: None)
        client.headers["x-session-token"] = "test-session"
        assert client.get("/api/health").status_code == 200
        assert client.post("/internal/shutdown").status_code == 403
        body = {"username": "unknown", "password": "mock"}
        endpoint = "/api/accounts/login"
        assert [client.post(endpoint, json=body).status_code for _ in range(6)] == [401] * 5 + [429]
