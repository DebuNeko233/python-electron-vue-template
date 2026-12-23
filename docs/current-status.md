# 当前开发状态

## 项目脚手架

[创建和配置指南](customization.md)覆盖命令行参数与交互模式。原始模板提供 `scripts/project.mjs create` 和 npx 入口。生成的项目保留 `pnpm configure` 和 `pnpm project:info`，项目标识与 Python 模块名在创建时确定。新增模板文件时核对 `scripts/lib/template-files.json`，修改忽略规则时同步 `scripts/lib/template.gitignore`。

运行 `node --test scripts/tests/project.test.mjs` 验证生成、配置、预览、输入校验和回滚。合并前检查 scaffold 工作流生成的自定义 Windows 加固包，包括中文 EXE 名称及自定义 Python 原生模块。

## 通用打包和进程管理

分支 `feature/portable-build-and-lifecycle` 从模板主线移植 [下游分支的通用改动](https://github.com/DebuNeko233/water_demo_copy/tree/7485f4fa3ab05d8804f0bca0a2eacf0ba1981115)。保留 SampleApp 示例、现有 IPC 接口、数据目录。构建命令与下游一致，`pnpm build` 默认增量加固，`pnpm build:full` 强制重新编译，`pnpm build:plain` 生成含源码的测试包。

- Nuitka 由 `backend/pyproject.toml` 的 `dev` 组统一管理，构建时复用兼容的开发环境，打包前后检查编译器未进入发行包。
- `scripts/build.mjs` 与 `scripts/lib/` 负责运行时复制校验、原生编译、缓存和发行包检查。
- `src/main/` 处理启动中的请求、重连取消和重复退出。开发模式仍由外部进程管理 Python。
- `scripts/tests/` 和 `scripts/smoke/` 覆盖独立单测与打包进程测试。

## 依赖更新

同步前端与 Electron 构建依赖的版本下限，更新 resedit 和 uv。后端按 Python 版本选择 httpx2，Linux CI 在默认环境之外单独验证 Python 3.10 的 TestClient。Python 生产依赖和 Nuitka 版本保持不变。

## 验证

运行 `pnpm test:backend`、`pnpm test:scripts` 与 `pnpm typecheck`。按[打包指南](portable-build.md)在 Windows x64 依次验证强制编译、普通包和默认增量构建。合并前查看 PR 对应的 quality 结果，确认两种输出相互独立，增量构建复用已验收的扩展，上传产物为加固版。
