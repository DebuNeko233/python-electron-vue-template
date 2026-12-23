# AI / 人类开发者交接指南（AGENTS.md）

从[开发文档](docs/README.md)进入。生成的项目可能只包含精简首页，先检查实际文件，不假设示例存在。

## 接手顺序

1. 在项目根目录运行 `pnpm project:info`。阅读[目录与改动范围](docs/project-structure.md)和[运行架构](docs/architecture.md)。
2. 修改接口先核对[通信契约](docs/communication.md)。业务开发参考[文本统计教程](docs/extend-features.md)。更换首页先读[示例移除清单](docs/remove-demo.md)。
3. 运行和排查参阅[启动指南](docs/manual-start.md)、[日志](docs/logging.md)及[故障排查](docs/troubleshooting.md)。发布前按[成品验证](docs/portable-build.md)检查实际 Windows 包。

## 责任边界（很重要）

| 用户需求 | 应修改的最小范围 |
| --- | --- |
| 修改菜单、页面 | `src/renderer/src/App.vue`、`views/HomeView.vue`，示例版另有 `demo/` |
| 前端 HTTP 接口 | `src/renderer/src/services/`，对应的 Python `api/` 与 `services/` |
| Python 算法、后台任务 | `backend/src/sample_backend/services/`，并在 `api/` 暴露接口 |
| WebSocket 事件 | `services/event_hub.py`、Python 业务 Service、前端 `composables/` |
| 新桌面权限 | `src/main/index.ts`、`src/preload/index.ts`、`src/shared/bridge.ts`、`services/desktop.ts` |
| uv 自动引导 / 校验 | `scripts/uv-bootstrap.mjs`、`scripts/tests/uv-bootstrap.test.mjs`；见 [引导指南](docs/uv-bootstrap.md) |
| 改 Python 版本或依赖 | `backend/.python-version`、`backend/pyproject.toml`（本地 `backend/uv.lock` 不提交） |
| 打包路径、便携目录 | `scripts/build.mjs`、`electron-builder.yml`、`src/main/backend-manager.ts` |
| 前端/后端日志 | `src/renderer/src/services/logger.ts`、`src/main/logging.ts`、`backend/src/sample_backend/core/logging.py`；完整规范见 [日志指南](docs/logging.md) |
| Python 启动与退出 | `src/main/backend-manager.ts`、`backend/src/sample_backend/__main__.py` |

## 不可破坏的契约

- **开发模式**：Python 是独立进程（8765 端口）。Electron 不得杀掉手动运行的 Python。
- **打包模式**：Electron 只管理它启动的 Python，动态端口、随机会话令牌与就绪握手不可删。
- Renderer 只能通过受限的 `window.desktop` 接口访问 Main/Python；禁止开放 `nodeIntegration` 或直接在 Vue 硬编码 Python 端口。
- Preload/IPC 不可暴露任意命令执行、完整 `ipcRenderer` 或发行版会话控制令牌。
- 当前 HTTP 桥只支持 `GET` / `POST` 和 `/api/...` 路径（无 query）。要扩展接口先补校验和测试。
- WebSocket **不持久化**历史；关键状态必须有可查询的 HTTP API。
- 退出顺序要保留优雅关闭与超时清理；实际运动设备还要有独立硬件安全措施。
- 开发 `backend/.venv` 不参与打包；发行版用 uv 的 Python 缓存复制新目录，不能每次重新下载已安装的相同解释器。
- **日志规范**：Renderer 使用 `createLogger(模块名)`，Main 使用 `console.info/warn/error`，Python 使用 Loguru；只记录必要状态、错误和关联 ID，不记录密钥、用户输入或文件原始路径。详见 [日志规范](docs/logging.md)。
- **uv 引导安全**：仅在开发机调用 `uv self version`，缺失时从 Astral 官方发布地址获取固定版本归档和 SHA-256 并校验；二进制只留在被忽略的 `.tools/uv/`，不得打入发行包或执行未经校验的下载脚本。
- **依赖策略**：仓库不提交 `pnpm-lock.yaml` 或 `backend/uv.lock`。pnpm 禁用锁文件；uv 可在本地生成被 Git 忽略的临时锁。依赖升级要执行 Windows 打包与测试，详见 [依赖管理](docs/dependencies.md)。
- 保持可维护：优先短函数、清晰名称、小范围修改、真实示例，不新增无需求的框架。

## 源码注释约定

- **优先解释原因与边界，而非重复语法**：IPC 授权、会话/关闭令牌、异步取消、进程所有权、超时/重连、缓存校验、Windows 路径处理和发行环境隔离，都应保留简短中文注释。
- 重要文件顶部可用一段注释交代职责；复杂分支前说明“为什么这样做”，而不是对每一行变量赋值逐条翻译。
- 注释应与代码事实一致。修改协议、安全限制或启动/构建流程时，必须同步修改附近注释和相关文档。
- 对直接可读的 Vue 模板、简单转发函数、CSS 属性及普通测试断言不强加注释；不要把注释当成日志、测试或类型检查的替代品。

## 脚本目录

`scripts/` 顶层仅放开发、环境引导、构建与清理入口；`scripts/tests/` 保存 Node 单元测试；`scripts/smoke/` 保存打包版真实进程测试；`scripts/lib/` 保存被复用的安全辅助函数。`pnpm dev:combined` 与 `pnpm dev` 共享 `scripts/dev.mjs`，修改启动逻辑必须同时验证两种模式。

## 项目配置

通过 `pnpm project:info` 查看项目参数，通过 `pnpm configure` 调整应用名、应用 ID、窗口、应用版本及 Python 版本。模板仓库新增需要随项目分发的文件时更新 `scripts/lib/template-files.json`。示例版生成项目另有 `pnpm demo:remove`，默认预览。精简版无需清理。

## 常用命令（从仓库根目录执行）

~~~powershell
pnpm install
pnpm dev
pnpm dev:combined
pnpm dev:backend
pnpm dev:frontend
pnpm check
pnpm python:info
pnpm python:use 3.11
pnpm build
~~~

注意：`python:use` 删除并重建 `backend/.venv`。Windows 下执行前必须关闭运行中的 Python。
`pnpm build` 默认生成 Windows x64 加固版，构建机需要 MSVC 和 Windows SDK。`pnpm build:full` 强制重编，`pnpm build:plain` 单独输出含源码的测试包。CI 仅上传加固版，详见[打包指南](docs/portable-build.md)。
`pnpm clean` 不应删除用户数据与全局 uv 缓存。

## 对 AI 的完成条件

修改前：
1. 把请求映射到正确目录，先读对应模块和测试。
2. 记录是否涉及 HTTP 类型、IPC 安全、生命周期、Python 依赖或打包路径。
3. 优先沿已有示例扩展，不另建并行通信通道。

修改后：
1. 检查修改文件是否包含易懂命名、异常处理和必要注释。
2. 如果改动了 HTTP / WS / IPC，则同步更新两端类型、路由、例子和文档。
3. 运行 `pnpm check`。
4. 改进程、打包或原生依赖时，还要让 Windows `pnpm build` 与相关 smoke 测试通过。
5. 明确说明实际运行了哪些测试、哪些没有跑；不要把“静态分析通过”说成“离线实机通过”。
6. 不引入大型框架，不修改无关模块，不隐瞒未实现的功能。

## 目前没有的东西

模板没有用户账号体系、数据库、自动更新、业务权限、持久任务队列、
跨平台发行保证、任意厂商 SDK/DLL/GPU 的自动封装。
业务提出明确需求并有测试标准后再逐步增加。
