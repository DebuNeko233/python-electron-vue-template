# 当前开发状态

## 模板维护

[PR #3](https://github.com/DebuNeko233/python-electron-vue-template/pull/3) 已合并。仓库运行完整示例。创建新项目默认使用 `minimal`，`--preset demo` 附带可移出的示例。脚手架命令、运行环境和删除边界见[开发文档](README.md)。

- 新增需要分发的文件时更新 `packages/create-python-electron-vue/template-files.json`。模板专用文件不要加入普通清单。修改忽略规则时同步 `packages/create-python-electron-vue/template.gitignore`。
- `scripts/lib/demo-preset.mjs` 是生成精简项目和清理示例的共同规则。改动示例文件或三个入口时，同时检查 `scripts/tests/project.test.mjs`。生成项目的 README 来自 `packages/create-python-electron-vue/project-readme.md`。
- Python 示例路由单独管理任务生命周期。事件按连接排队，慢连接重连后从 HTTP 恢复状态。渲染层按帧更新事件列表，业务监听逐条处理。Main 取消旧会话请求，基础成品检查与示例检查分开。
- Windows 运行时复制、进程管理和三种构建方式源自[下游通用改进](https://github.com/DebuNeko233/water_demo_copy/tree/7485f4fa3ab05d8804f0bca0a2eacf0ba1981115)。Nuitka 保留在 `dev` 依赖组。依赖调整见[更新记录](../CHANGELOG.md)。

## 向导和功能开关

通过 `node scripts/project.mjs create` 创建项目，`pnpm configure` 可重新选择功能。后端的 `desktop_features.py` 保存 SQLite 和账号选项，`src/shared/app-config.json` 保存崩溃记录和更新配置。用 `pnpm project:info` 核对。变更后按[创建与配置](customization.md)验证默认项目和带账号的项目，确认清理示例后仍能登录。

## 运行时与交付

- [三模块](modules.md)已按包分开。生成项目跟踪两个本地运行时，可预览、单端升级和回滚。CLI 在仓库内用 `pnpm pack:cli` 生成独立归档。
- 增加协议与项目身份检查、独立连接状态、二进制事件和 Python 进程间共享内存。账号、SQLite、插件和更新按需配置。[渲染层](renderer.md)提供多窗口设置、主题和语言。
- Windows 继续支持绿色包和完整审计。`pnpm build:release` 面向 NSIS、DMG/ZIP 和 AppImage，按本机系统构建。证书、可信更新服务、真实设备和目标系统分发由应用方验收。

## 合并前复查

运行 `pnpm check` 和 `uv run --project backend python -IB -m unittest discover -s scripts/tests`。检查 [quality](../.github/workflows/quality.yml) 对完整示例的 Linux、macOS 与 Windows 验证，以及 [scaffold](../.github/workflows/scaffold.yml) 从实际 npm 包生成自定义精简项目的 Windows 验证。确认两类项目都能构建，清理后的项目与同配置精简版一致。
