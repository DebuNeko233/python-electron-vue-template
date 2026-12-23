# Python 后端

从项目根目录执行 `pnpm dev:backend`。服务启动后访问 [健康检查](http://127.0.0.1:8765/api/health)和 [API 文档](http://127.0.0.1:8765/docs)。使用 `pnpm test:backend` 运行后端测试。

若系统已有 uv，也可在当前 `backend/` 目录执行 `uv run python -m sample_backend --dev`。两种启动方式选一种。直接执行 `main.py` 会丢失包上下文，导致相对导入失败。

| 文件 | 职责 |
| --- | --- |
| [__main__.py](src/sample_backend/__main__.py) | 开发热重载、发行版动态端口、就绪文件与父进程检测 |
| [main.py](src/sample_backend/main.py) | 应用工厂、中间件、路由注册与事件中心的生命周期 |
| [api/routes.py](src/sample_backend/api/routes.py) | 健康检查与业务路由的起点 |
| [api/websocket.py](src/sample_backend/api/websocket.py) | 握手和会话鉴权 |
| [services/event_hub.py](src/sample_backend/services/event_hub.py) | 按连接排队和广播事件 |
| [api/control.py](src/sample_backend/api/control.py) | 独立令牌保护的内部停机接口 |

示例版额外提供 `api/demo.py` 和 `services/demo_jobs.py`。业务开发前可[移除示例](../docs/remove-demo.md)。添加业务功能见[文本统计教程](../docs/extend-features.md)，维护环境见[依赖指南](../docs/dependencies.md)。
