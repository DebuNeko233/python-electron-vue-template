# 当前开发状态

## 模板维护

分支 `feature/portable-build-and-lifecycle` 对应 [PR #3](https://github.com/DebuNeko233/python-electron-vue-template/pull/3)。仓库运行完整示例。创建新项目默认使用 `minimal`，`--preset demo` 附带可移出的示例。脚手架命令、运行环境和删除边界见[开发文档](README.md)。

- 新增需要分发的文件时更新 `scripts/lib/template-files.json`。模板专用文件不要加入普通清单。修改忽略规则时同步 `scripts/lib/template.gitignore`。
- `scripts/lib/demo-preset.mjs` 是生成精简项目和清理示例的共同规则。改动示例文件或三个入口时，同时检查 `scripts/tests/project.test.mjs`。生成项目的 README 来自 `scripts/lib/project-readme.md`。
- Python 示例路由单独管理任务生命周期。事件按连接排队，慢连接重连后从 HTTP 恢复状态。渲染层按帧更新事件列表，业务监听逐条处理。Main 取消旧会话请求，基础成品检查与示例检查分开。
- Windows 运行时复制、进程管理和三种构建方式源自[下游通用改进](https://github.com/DebuNeko233/water_demo_copy/tree/7485f4fa3ab05d8804f0bca0a2eacf0ba1981115)。Nuitka 保留在 `dev` 依赖组。依赖调整见[更新记录](../CHANGELOG.md)。

## 合并前复查

运行 `pnpm check` 和 `uv run --project backend python -IB -m unittest discover -s scripts/tests`。检查 [quality](../.github/workflows/quality.yml) 对完整示例的 Linux 与 Windows 验证，以及 [scaffold](../.github/workflows/scaffold.yml) 从实际 npm 包生成自定义精简项目的 Windows 验证。确认两类项目都能构建，清理后的项目与同配置精简版一致。
