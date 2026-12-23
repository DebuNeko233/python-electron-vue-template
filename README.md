# Python + Electron + Vue

用 Vue 3 和 TypeScript 写桌面界面，用 FastAPI 跑本地 Python 业务。开发时两端可以单独调试，发布时将应用和独立 Python 一起交付。支持在 Windows x64、macOS 和 Linux 上分别构建。

[快速上手](docs/getting-started.md) · [移除示例](docs/remove-demo.md) · [写第一个功能](docs/extend-features.md) · [打包交付](docs/portable-build.md) · [全部文档](docs/README.md)

## 创建一个应用

准备 **Node.js 22.12+、pnpm 和 Git**。在终端运行下面的命令，打开创建向导。`npx` 后的 `--yes` 只确认下载工具，向导仍会打开。

```powershell
npx --yes "github:DebuNeko233/python-electron-vue-template" create my-app
```

上面的命令使用默认分支。已有模板或想试用其他分支时，在模板根目录运行 `node scripts/project.mjs create ../my-app`。目标必须是新目录或空目录。

用 **↑ ↓** 移动，**空格** 勾选功能，**Enter** 确认，**Esc** 返回。项目名和 Python 模块名会自动生成，写入前可以逐项修改。

| 想做什么 | 向导选择 | 第一次启动会看到什么 |
| --- | --- | --- |
| 直接开发业务 | `minimal`，默认 | 应用名和 Python 连接状态，首页在 `src/renderer/src/views/HomeView.vue` |
| 先熟悉三种通信 | `demo` | HTTP 回显、可取消任务、实时事件和文件选择。体验后即可[移除示例](docs/remove-demo.md) |

两种预设都能勾选 SQLite、账号权限、本地崩溃记录和自动更新。默认只开启本地崩溃记录。勾选账号会自动启用 SQLite，勾选更新需提供 HTTPS 发行目录。详见[功能选项和命令参数](docs/customization.md)。

进入创建好的项目，按向导输出的命令启动。以下是默认项目的步骤。

```powershell
cd my-app
pnpm install
pnpm dev
```

**启用登录**时，请先在 `pnpm install` 和 `pnpm dev` 之间执行向导给出的 `pnpm account:add` 命令，按提示设置密码。示例账号具有选取文件和打开日志的权限，详见[首次启动](docs/getting-started.md)。首次启动需要联网准备 Electron、uv 和 Python。

## 从开发到交付

1. **确认启动**。检查进程状态、HTTP 就绪和 WebSocket 在线三个指示。若未连接，先[检查开发端口和后端日志](docs/troubleshooting.md)。
2. **定好名称**。打开 `pnpm configure`，选择要修改的功能、显示名、应用 ID、版本或窗口尺寸。用 `pnpm project:info` 查看。Python 模块名只在创建时指定。
3. **替换首页**。跟着[从接口到页面](docs/extend-features.md)加一个功能。执行 `pnpm check` 运行类型检查和前后端测试。
4. **打包**。在目标系统执行 `pnpm build` 生成解包目录，或 `pnpm build:release` 生成安装包。普通测试包可用 `pnpm build:plain`。

## 框架和业务放在哪里

| 模块 | 负责什么 |
| --- | --- |
| [create-python-electron-vue](packages/create-python-electron-vue/README.md) | 创建项目、配置和升级。用 `pnpm pack:cli` 生成独立 npm 包 |
| [electron-python-runtime](packages/electron-python-runtime/README.md) | 窗口权限、IPC、后端启停和重连、事件与二进制通道、崩溃记录、更新 |
| [python-desktop-runtime](packages/python-desktop-runtime/README.md) | 本地服务、SQLite、账号权限、插件、任务调度、进程池和共享内存 |

日常开发改 `src/` 和 `backend/`，两个运行时留在 `packages/`。通过[升级指南](docs/modules.md)单独升级任意一端。账号、数据库和自动更新按需启用，界面自带[中英文、主题和设置窗口](docs/renderer.md)。

## 开发者入口

| 任务 | 文档 |
| --- | --- |
| 自动创建、配置或切换 Python | [命令参数](docs/customization.md) · [依赖管理](docs/dependencies.md) |
| 找到改动位置、理解进程关系 | [工程目录](docs/project-structure.md) · [运行架构](docs/architecture.md) · [通信契约](docs/communication.md) |
| 排查连接、日志或打包问题 | [分开启动](docs/manual-start.md) · [日志](docs/logging.md) · [故障排查](docs/troubleshooting.md) |
| 维护模板 | [开发约定](AGENTS.md) · [当前状态](docs/current-status.md) · [更新记录](CHANGELOG.md) |

签名、更新源和分发由应用维护者配置。厂商 SDK、硬件驱动、模型文件和额外原生库需在目标设备单独验收。
