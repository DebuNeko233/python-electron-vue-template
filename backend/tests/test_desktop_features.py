"""验证脚手架选项在实际应用入口生效，测试库仅写入临时目录。"""

from fastapi.testclient import TestClient

from sample_backend.desktop_features import ACCOUNTS, STORAGE
from sample_backend.main import app, create_app


def test_configured_entry(monkeypatch, tmp_path):
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("APP_SESSION_TOKEN", raising=False)
    with TestClient(app) as client:
        assert client.get("/api/health").json()["accounts"] is ACCOUNTS
        assert (tmp_path / "desktop.sqlite3").is_file() is (STORAGE or ACCOUNTS)
        if ACCOUNTS:
            assert client.get("/api/accounts/me").status_code == 401


def test_first_account_survives_restart(monkeypatch, tmp_path):
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("APP_SESSION_TOKEN", raising=False)
    credentials = {"username": "test_user", "password": "test passphrase only"}
    setup = create_app(storage=True)
    with TestClient(setup):
        setup.state.store.create_user(**credentials)
    with TestClient(create_app(accounts=True)) as client:
        login = client.post("/api/accounts/login", json=credentials)
        assert login.status_code == 200
        profile = client.get("/api/accounts/me", headers={"x-user-token": login.json()["token"]})
        assert profile.json() == {"username": "test_user", "permissions": []}
