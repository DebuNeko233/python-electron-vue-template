"""回显、任务和跨请求状态均由示例路由提供。"""

from fastapi.testclient import TestClient
from loguru import logger

from sample_backend.main import create_app

app = create_app()


def test_echo():
    with TestClient(app) as client:
        response = client.post("/api/echo", json={"message": "hello"})
        assert response.status_code == 200
        assert response.json()["message"] == "hello"


def test_echo_rejects_empty_input():
    with TestClient(app) as client:
        assert client.post("/api/echo", json={"message": ""}).status_code == 422


def test_cancel_demo_task_and_query_final_state():
    with TestClient(app) as client:
        started = client.post("/api/tasks/demo").json()
        task_id = started["task_id"]

        response = client.post(f"/api/tasks/{task_id}/cancel")
        assert response.status_code == 200
        assert response.json()["status"] == "cancelled"

        state = client.get(f"/api/tasks/{task_id}")
        assert state.json()["status"] == "cancelled"


def test_cancel_unknown_task_returns_404():
    with TestClient(app) as client:
        assert client.post("/api/tasks/unknown/cancel").status_code == 404


def test_separate_application_instances_have_independent_tasks():
    first = create_app()
    second = create_app()

    with TestClient(first) as a, TestClient(second) as b:
        task_id = a.post("/api/tasks/demo").json()["task_id"]
        assert a.get(f"/api/tasks/{task_id}").status_code == 200
        assert b.get(f"/api/tasks/{task_id}").status_code == 404
        a.post(f"/api/tasks/{task_id}/cancel")


def test_backend_log_writes_events_without_echo_payload(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path))
    private_text = "PRIVATE_ECHO_PAYLOAD_NEVER_LOG_ME"

    with TestClient(create_app()) as client:
        response = client.post("/api/echo", json={"message": private_text})
        assert response.status_code == 200
        assert response.json()["message"] == private_text

    # Loguru file logging uses enqueue=True; flush its queued records first.
    logger.complete()
    log_file = tmp_path / "logs" / "backend.log"
    assert log_file.is_file()
    data = log_file.read_text(encoding="utf-8")
    assert "Echo request received" in data
    assert private_text not in data
