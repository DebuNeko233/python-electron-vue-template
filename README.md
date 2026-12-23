# Python + Electron + Vue

用 Vue 3 和 TypeScript 写桌面界面，用 FastAPI 跑本地 Python 业务。开发时两端可以单独调试，发布时将应用和独立 Python 一起交付给 Windows x64 用户。

[快速上手](docs/getting-started.md) · [移除示例](docs/remove-demo.md) · [写第一个功能](docs/extend-features.md) · [打包交付](docs/portable-build.md) · [全部文档](docs/README.md)

## 创建一个应用

开发机需要 **Windows x64、Node.js 22.12+、pnpm**。用 GitHub 命令创建还需 Git。首次运行请联网，开发脚本会按需准备 Electron、uv 和 Python。

```powershell
npx --yes "github:DebuNeko233/python-electron-vue-template" create my-app
cd my-app
pnpm install
pnpm dev
```

上面的命令使用默认分支。**已经下载仓库或正在试用其他分支**时，在模板根目录执行 `node scripts/project.mjs create ../my-app`，再进入 `../my-app` 安装和启动。目标必须是新目录或空目录。

| 想做什么 | 向导选择 | 第一次启动会看到什么 |
| --- | --- | --- |
| 直接开发业务 | `minimal`，默认 | 应用名和 Python 连接状态，首页在 `src/renderer/src/views/HomeView.vue` |
| 先熟悉三种通信 | `demo` | HTTP 回显、可取消任务、实时事件和文件选择。体验后即可[移除示例](docs/remove-demo.md) |

只想试用模板仓库本身时，直接在根目录运行 `pnpm install` 和 `pnpm dev`，会打开示例版。新业务建议单独创建，生成的项目独立运行，没有上游提交历史。

## 从开发到交付

1. **确认启动**。窗口出现 `Python ready`。若未连接，先[检查开发端口和后端日志](docs/troubleshooting.md)。
2. **定好名称**。`pnpm configure` 可设置中文显示名、应用 ID、版本和窗口。用 `pnpm project:info` 查看。Python 模块名只在创建时指定。
3. **替换首页**。跟着[从接口到页面](docs/extend-features.md)加一个功能。执行 `pnpm check` 运行类型检查和前后端测试。
4. **打包**。安装 MSVC 和 Windows SDK 后执行 `pnpm build`，交付整个 `dist/win-unpacked/`。只有测试源码包时可用 `pnpm build:plain`。

## 开发者入口

| 任务 | 文档 |
| --- | --- |
| 自动创建、配置或切换 Python | [命令参数](docs/customization.md) · [依赖管理](docs/dependencies.md) |
| 找到改动位置、理解进程关系 | [工程目录](docs/project-structure.md) · [运行架构](docs/architecture.md) · [通信契约](docs/communication.md) |
| 排查连接、日志或打包问题 | [分开启动](docs/manual-start.md) · [日志](docs/logging.md) · [故障排查](docs/troubleshooting.md) |
| 维护模板 | [开发约定](AGENTS.md) · [当前状态](docs/current-status.md) · [更新记录](CHANGELOG.md) |

当前发行流程面向 Windows x64。厂商 SDK、硬件驱动、模型文件和额外原生库需在目标设备单独验收。
