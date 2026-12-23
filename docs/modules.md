# 模块边界与独立升级

创建项目只需运行一次脚手架。生成目录可独立提交到自己的仓库，安装依赖时用本地运行时。无需保留模板仓库或依赖某个 npm、PyPI 发布版本。

| 包 | 负责 | 应用如何使用 |
| --- | --- | --- |
| `create-python-electron-vue` | 创建、配置、预览与升级 | 模板仓库内执行 `node scripts/project.mjs`，或用打包后的 CLI。生成项目保留本地配置命令 |
| [electron-python-runtime](../packages/electron-python-runtime/) | 窗口、进程生命周期、IPC、HTTP、WebSocket、二进制帧、崩溃记录、更新 | 在 [Main](../src/main/index.ts) 注册窗口、权限和可信插件，在 [Preload](../src/preload/index.ts) 暴露桥接接口 |
| [python-desktop-runtime](../packages/python-desktop-runtime/README.md) | FastAPI 应用、鉴权、事件、存储、任务、进程池、共享内存 | 在 [应用工厂](../backend/src/sample_backend/main.py) 选择服务和挂载业务路由 |

业务代码留在 `src/`、`backend/` 和自己的资源目录。要新增一个接口，直接按照[从接口到页面](extend-features.md)修改应用。要更换界面，保留桥接和连接状态逻辑，按[移除示例](remove-demo.md)清理演示代码。默认精简版可以直接开始开发。

## 升级已生成的应用

1. 提交应用当前改动，停止开发进程。取一份可信的新版模板，进入**新版模板根目录**。以下假设应用目录是旁边的 `my-app`。
2. 运行预览，确认列出的模块、版本和文件。默认同时检查两端，也可只选一端。

```sh
node scripts/project.mjs upgrade ../my-app
node scripts/project.mjs upgrade ../my-app --module electron
node scripts/project.mjs upgrade ../my-app --module python
```

3. 确认后给选定的命令添加 `--yes`。例如只更新 Python 运行时。

```sh
node scripts/project.mjs upgrade ../my-app --module python --yes
cd ../my-app
pnpm install
pnpm run setup
pnpm check
```

脚手架读取生成时的 `framework.json`，检查已登记文件的摘要及额外文件。选中包有本地改动、出现链接、版本回退或主次版本不同都会停止。请把业务扩展移到应用入口，在自己的版本控制里手工合并冲突。旧项目没有该清单时，用新模板生成空项目，对照迁移入口和依赖。

替换范围限于所选运行时目录和 `framework.json`。不会自动改写业务、构建脚本或应用依赖。重大版本迁移和额外的依赖变更请按更新记录单独处理。替换前保存原文件到项目旁的 `my-app-runtimes-*`。若后续验证失败，关闭应用，将备份中的包目录和清单一并还原，重新安装和验证。

## 独立打包

在模板仓库根目录执行。CLI 压缩包包含创建项目所需的快照。Electron 包导出 TypeScript 入口，交给 electron-vite 编译。Python 包可独立安装为 wheel。

```sh
pnpm pack:cli
npm pack ./packages/electron-python-runtime --pack-destination dist/modules
uv build --wheel packages/python-desktop-runtime --out-dir dist/modules
```

命令只生成本地文件。若自行改用发布版本，同时替换 `package.json`、`pnpm-workspace.yaml` 的路径覆盖和 `backend/pyproject.toml` 的 uv 来源，并调整构建中安装本地 Python 包的步骤。

## 选择可选能力

- **账号、权限和持久化**。通过[创建向导或 `pnpm configure`](customization.md)单独开启 SQLite，或勾选账号权限一并启用数据库。在开发项目中用 `pnpm account:add developer` 创建用户。桌面权限与 Python 路由权限需[分别设置](../packages/python-desktop-runtime/README.md)。
- **进程与数据**。用 `app.state.scheduler` 调度、取消或派发计算。Python 进程间可用 `SharedFrameRing` 暂存最新帧。发往窗口走二进制 WebSocket 和 IPC，会发生复制。高频预览会丢弃旧帧，完整录制应在数据源单独落盘。
- **窗口和界面**。默认有主窗口和设置窗口。窗口按权限调用 IPC。中英文、主题以及偏好同步见[界面说明](renderer.md)。崩溃信息只保留在本机，不自动上传。
- **交付**。资源登记、签名、默认关闭的自动更新和不同平台的发行命令见[打包与验收](portable-build.md)。
