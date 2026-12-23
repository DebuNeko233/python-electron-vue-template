# 业务后端

本目录只维护当前应用。通用的进程监测、鉴权、WebSocket 和系统服务由 [python-desktop-runtime](../packages/python-desktop-runtime/README.md) 提供。开发时 uv 通过本地路径安装运行时，生成项目拥有自己的副本。

## 启动与修改

在项目根目录执行 `pnpm dev:backend`。开发模式默认访问 [健康检查](http://127.0.0.1:8765/api/health)和 [API 文档](http://127.0.0.1:8765/docs)。另一个项目正在占用 8765 时，先停止原服务。发行版使用动态端口和独立会话，不要手动启动开发后端配合发行版。

已安装 uv 时也可在当前 `backend/` 目录执行 `uv run python -m sample_backend --dev`。两种启动方式只选一种。

| 位置 | 修改内容 |
| --- | --- |
| [desktop_features.py](src/sample_backend/desktop_features.py) | 由脚手架配置 SQLite 和本地账号开关 |
| [main.py](src/sample_backend/main.py) | 载入桌面服务开关，注册业务路由和插件 |
| [api/routes.py](src/sample_backend/api/routes.py) | 业务 API，路由前缀为 `/api` |
| `src/sample_backend/services/` | 业务逻辑、后台计算和数据处理 |
| [__main__.py](src/sample_backend/__main__.py) | 指向业务入口，其余启动流程由运行时处理 |
| `tests/` | 当前项目的接口和服务测试 |

在项目根目录运行 `pnpm test:backend` 同时验证业务与运行时。示例项目额外带有 `api/demo.py` 和 `services/demo_jobs.py`，可以按[示例移除指南](../docs/remove-demo.md)清理。

## 创建第一个本地账号

在创建向导中勾选「账号权限」，或停止应用后运行 `pnpm configure` 启用账号。账号依赖 SQLite。仅启用数据库时仍可直接使用应用，无需登录。

首次启动账号模式前，在项目根目录的交互式终端执行以下命令。将 `analyst` 换成你的用户名。按提示输入两次相同的密码（12–256 个字符），输入时不会显示密码。请勿将密码写在命令行中。

```powershell
pnpm account:add analyst
pnpm dev
```

默认不预置账号，也不授予额外权限。需要打开日志目录或选择文件时，在开户时明确授权，例如 `pnpm account:add operator --grant desktop.logs --grant desktop.files`。账号模式要求业务 HTTP 接口、事件流和 API 文档先登录。要区分业务访问权限，请在路由上使用 `Depends(require_permission("report.read"))` 并给相应用户授予 `--grant report.read`，详见[账号和插件示例](../packages/python-desktop-runtime/README.md)。

开发库默认为用户主目录下的 `.python-electron-vue-sample/desktop.sqlite3`。如果设置了 `APP_DATA_DIR`，开户和启动应用时请使用同一目录。关闭账号或数据库开关会保留已有数据。

发行版使用 Electron 设置的 `APP_DATA_DIR/desktop.sqlite3`，通常位于应用的 `userData/data` 目录。它与开发库相互独立。应在目标用户的实际数据目录为该用户单独开户，避免把测试账号或密码数据库打进安装包。先退出应用，以目标用户身份运行随包解释器。解释器路径由 `resources/backend/manifest.json` 的 `python` 字段给出，相对于该清单所在目录。在 macOS 上从 `Contents/Resources/backend` 查找清单。

例如在 Windows 的应用目录中执行以下命令，把 `$data` 替换为实际数据目录。开户后启动应用，验证登录成功且 WebSocket 在线。

```powershell
$data = "C:\Users\用户名\AppData\Roaming\应用名\data"
.\resources\backend\runtime\python.exe -IB -m python_desktop_runtime.admin "$data\desktop.sqlite3" operator
```

其他开发入口包括[文本统计教程](../docs/extend-features.md)、[依赖管理](../docs/dependencies.md)和[通信契约](../docs/communication.md)。
