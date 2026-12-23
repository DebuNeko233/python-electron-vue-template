# 业务后端

本目录只维护当前应用。通用的进程监测、鉴权、WebSocket 和系统服务由 [python-desktop-runtime](../packages/python-desktop-runtime/README.md) 提供。开发时 uv 通过本地路径安装运行时，生成项目拥有自己的副本。

## 启动与修改

在项目根目录执行 `pnpm dev:backend`。开发模式默认访问 [健康检查](http://127.0.0.1:8765/api/health)和 [API 文档](http://127.0.0.1:8765/docs)。另一个项目正在占用 8765 时，先停止原服务。发行版使用动态端口和独立会话，不要手动启动开发后端配合发行版。

已安装 uv 时也可在当前 `backend/` 目录执行 `uv run python -m sample_backend --dev`。两种启动方式只选一种。

| 位置 | 修改内容 |
| --- | --- |
| [main.py](src/sample_backend/main.py) | 选择账号、数据库和插件等能力，注册业务路由 |
| [api/routes.py](src/sample_backend/api/routes.py) | 业务 API，路由前缀为 `/api` |
| `src/sample_backend/services/` | 业务逻辑、后台计算和数据处理 |
| [__main__.py](src/sample_backend/__main__.py) | 指向业务入口，其余启动流程由运行时处理 |
| `tests/` | 当前项目的接口和服务测试 |

在项目根目录运行 `pnpm test:backend` 同时验证业务与运行时。示例项目额外带有 `api/demo.py` 和 `services/demo_jobs.py`，可以按[示例移除指南](../docs/remove-demo.md)清理。

## 启用本地账号

1. 停止应用。在项目根目录用下面的命令创建开发用户，按提示输入密码。命令需要系统 uv，或将 `uv` 替换为[项目本地 uv 路径](../docs/uv-bootstrap.md)。
2. 将 [main.py](src/sample_backend/main.py) 最后一行改为 `app = create_app(accounts=True)`，再启动开发环境。账号模式下，业务 HTTP 接口、事件流和 API 文档都要求登录。
3. 在需要细分权限的业务路由上使用 `Depends(require_permission("report.read"))`。登录本身不限制不同账号可以访问哪些业务，详见[账号和插件示例](../packages/python-desktop-runtime/README.md)。

```powershell
uv run --project backend python -m python_desktop_runtime.admin "$HOME/.python-electron-vue-sample/desktop.sqlite3" analyst --grant report.read --grant desktop.logs --grant desktop.files
```

示例中的 `desktop.logs` 和 `desktop.files` 分别用于打开日志目录和选择文件。只给账号授予所需权限。

发行版使用 Electron 设置的 `APP_DATA_DIR/desktop.sqlite3`，通常位于应用的 `userData/data` 目录。它与开发库相互独立。应在目标用户的实际数据目录为该用户单独开户，避免把测试账号或密码数据库打进安装包。目标机可由管理员运行随包的 `resources/backend/runtime/python.exe -IB -m python_desktop_runtime.admin` 并传入上述数据库路径与用户名。

其他开发入口包括[文本统计教程](../docs/extend-features.md)、[依赖管理](../docs/dependencies.md)和[通信契约](../docs/communication.md)。
