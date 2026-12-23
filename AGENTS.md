# 开发者交接指南

先运行 `pnpm project:info`，确认模块名与配置，再查看[开发文档](docs/README.md)和[目录与改动范围](docs/project-structure.md)。精简版只有基础界面，接手时先确认示例文件是否存在。新增业务参考[文本统计教程](docs/extend-features.md)，更换首页先读[示例清理](docs/remove-demo.md)。

## 责任边界

| 需求 | 从这里开始 |
| --- | --- |
| 修改页面、主题或语言 | `src/renderer/src/App.vue`、`views/`、`composables/usePreferences.ts`，示例版另有 `demo/` |
| 新增 HTTP 接口或推送事件 | `backend/src/sample_backend/api/` 和 `services/`，前端 `src/renderer/src/services/` 和 `composables/` |
| 配置登录和 SQLite、注册服务或插件 | `pnpm configure` 和[功能开关](backend/src/sample_backend/desktop_features.py)、[业务入口](backend/src/sample_backend/main.py)和 [Python 运行时说明](packages/python-desktop-runtime/README.md) |
| 配置窗口、权限和进程 | [桌面入口](src/main/index.ts)、`src/preload/index.ts`、`src/shared/app-config.json` |
| 修改 Electron 运行时 | `packages/electron-python-runtime/src/` 下的 `bridge.ts`、`preload.ts`、`ipc.ts`、`windows.ts`、`backend-manager.ts`、`event-stream.ts` |
| 修改 Python 运行时 | `packages/python-desktop-runtime/src/python_desktop_runtime/` 下的 `server.py`、`application.py`、`event_hub.py` 等 |
| uv 自动引导和校验 | `scripts/uv-bootstrap.mjs`、`scripts/tests/uv-bootstrap.test.mjs` 和[引导指南](docs/uv-bootstrap.md) |
| 改 Python 版本或依赖 | `backend/.python-version`、`backend/pyproject.toml` 和[依赖管理](docs/dependencies.md) |
| 打包路径、额外资源 | `scripts/build.mjs`、`electron-builder.yml`、`desktop-resources.json` 和[打包指南](docs/portable-build.md) |

模板仓库还包含脚手架 `packages/create-python-electron-vue/`，新增需要分发的文件时更新该目录下的 `template-files.json`。生成项目只携带两个运行时，`framework.json` 记录其版本与文件摘要。把业务放在 `src/` 和 `backend/`，直接改动运行时会影响[后续升级](docs/customization.md)。仅生成的示例版有 `pnpm demo:remove`，默认只预览。

## 不可破坏的契约

- 开发环境由外部终端启动 Python，监听 `127.0.0.1:8765`。Electron 不得终止手动启动的进程。单终端开发启动器只回收自己启动的进程。
- 发行包由 Electron 启动 Python，使用动态端口、就绪文件和随机会话令牌。退出时先请求优雅停机，超时只清理自己启动的进程。详见[运行架构](docs/architecture.md)。
- 两种模式都要验证健康检查与 WebSocket 首条事件的项目标识和协议版本。`project` 必须与 Python 模块名一致。WebSocket 不保留历史，关键状态要有可查询的 HTTP 接口。
- Vue 只通过 `window.desktop` 访问 Main 和 Python。保持渲染进程隔离，禁止暴露 `ipcRenderer`、任意命令执行、内部令牌或端口。窗口权限、账号授权和业务接口权限分开检查。
- HTTP 桥只支持 `GET`、`POST` 和不带查询参数的 `/api/...` 路径。修改协议先核对[通信契约](docs/communication.md)，同时更新两端类型、校验、错误处理与测试。
- Vue 使用 `createLogger(模块名)`，Main 使用 `console.info/warn/error`，Python 使用 Loguru。只记录必要状态、错误和关联 ID，不记录密钥、用户输入或原始路径。参阅[日志指南](docs/logging.md)。
- 开发机使用 `uv self version` 检测 uv。缺失时从 Astral 官方发布地址获取固定版本归档和 SHA-256 并校验。`.tools/uv/`、`backend/.venv/` 和开发依赖不打入发行包。构建使用 uv 缓存中的解释器副本。
- 仓库不提交 `pnpm-lock.yaml` 或 `backend/uv.lock`。`pnpm clean` 不应删除用户数据与全局 uv 缓存。

## 开发与验收

从项目根目录执行。`pnpm configure` 调整应用参数和可选功能。启用登录后首次开发前，请按[后端说明](backend/README.md)创建本地账号。`pnpm python:use 3.11` 会重建 `backend/.venv`，执行前先关闭使用该环境的进程。

~~~powershell
pnpm install
pnpm run setup
pnpm dev
~~~

1. 修改前阅读相应模块和测试。注释优先解释 IPC 授权、异步取消、进程所有权、超时重连、缓存校验与发行环境隔离等决策。
2. `scripts/` 放脚本入口，`scripts/lib/` 保存复用函数，`scripts/tests/` 保存脚本测试，`scripts/smoke/` 检查真实成品。修改 `scripts/dev.mjs` 要验证 `pnpm dev` 和 `pnpm dev:combined`，也可按[手动启动](docs/manual-start.md)分开调试。
3. 修改后运行 `pnpm check`。改脚手架时还要创建精简版和示例版，验证示例移除后仍可独立运行。
4. 改进程、打包或原生依赖时，在目标平台运行 `pnpm build` 和成品测试。`pnpm build:full` 强制重编，`pnpm build:plain` 输出含源码的测试包，`pnpm build:release` 构建安装包。Windows x64 加固构建需要 MSVC 和 Windows SDK。
5. 说明实际运行过的测试与仍需实机确认的部分。排查问题时参阅[故障排查](docs/troubleshooting.md)。

## 可选能力的边界

SQLite、账号授权和插件需由应用显式选择。调度器的任务在内存中，跨进程重启恢复需业务自行持久化。自动更新依赖安装包及发布端配置。不同平台的签名、厂商 SDK、GPU 驱动和外接设备都要在目标环境验证。实际运动设备还应有独立硬件安全措施。
