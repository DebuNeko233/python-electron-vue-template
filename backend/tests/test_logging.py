"""Verify that startup logs neither data paths nor secrets."""

from fastapi.testclient import TestClient
from loguru import logger

from sample_backend.main import create_app


def test_startup_log_omits_user_data_and_session(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("APP_SESSION_TOKEN", "PRIVATE_SESSION_NEVER_LOG_ME")
    with TestClient(create_app()) as client:
        assert client.get("/api/health").status_code == 401

    logger.complete()
    data = (tmp_path / "logs" / "backend.log").read_text(encoding="utf-8")
    assert "FastAPI is shutting down" in data
    assert str(tmp_path) not in data
    assert "PRIVATE_SESSION_NEVER_LOG_ME" not in data
