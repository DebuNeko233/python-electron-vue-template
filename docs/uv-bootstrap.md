# 开发脚本如何找到 uv

在项目根目录运行以下命令，确认后端解释器路径和版本。

```powershell
pnpm python:info
```

首次运行可能下载 uv、Python 和依赖。命令成功后，开发环境通常位于 `backend/.venv/`。**项目本地的 uv 不会加入系统 PATH**，因此此时在终端直接输入 `uv` 仍可能提示找不到命令。

## 哪些操作需要 uv

- `pnpm run setup`、`pnpm dev`、`pnpm dev:combined`、`pnpm dev:backend`、`pnpm test:backend`、`pnpm python:info`、`pnpm python:list`、`pnpm python:use` 和三种打包命令都会检查 uv。
- `pnpm install` 和 `pnpm dev:frontend` 不需要 uv。前端单独启动后，依赖 Python 的功能需要等后端上线。
- 最终用户直接运行[发行目录](portable-build.md)中的 EXE。程序使用内置 CPython，不需要 uv。

## 查找顺序

1. [引导脚本](../scripts/uv-bootstrap.mjs)执行 `uv self version`，如果命令成功且返回可识别的版本号，就使用系统 uv。
2. 否则查找项目缓存。Windows x64 的路径为 `.tools/uv/0.13.15/win32-x64/uv.exe`。这里的版本号只用于引导工具，Python 版本由 `backend/.python-version` 决定。
3. 两处均不可用时，从 [Astral 官方发布页](https://github.com/astral-sh/uv/releases)下载对应平台的归档和 `.sha256`。校验一致后才用系统 `tar` 解压，写入缓存并检查可执行文件。多个终端同时启动时使用同一把下载锁。

脚本提供 Windows、Linux 和 macOS 的 x64、ARM64 归档选择。应用构建支持的系统与架构以[打包指南](portable-build.md)为准。`.tools/` 由 Git 忽略，不和应用一起分发。

## 下载失败时

| 提示 | 检查方法 |
| --- | --- |
| 下载超时或 HTTP 错误 | 确认网络可读取 GitHub Releases 的归档及对应校验文件。受限网络可先按 [uv 安装指南](https://docs.astral.sh/uv/getting-started/installation/)安装系统 uv，再开终端重试 |
| `SHA256 mismatch` | 停止使用该归档，检查下载是否完整、代理是否返回了其他内容。保留校验步骤 |
| `Could not extract` | 用 `Get-Command tar` 确认解压工具可用，再检查临时目录是否可写 |
| `Timed out waiting for another uv bootstrap` | 等待其他启动进程结束后重试。脚本会处理超时的下载锁 |

如果日志已开始下载 Python 或解析 Python 包，uv 已可用，接下来检查[依赖和解释器](dependencies.md)。缓存中只有 uv 时，首次安装解释器和依赖仍需网络。

修改引导版本时同步检查 `BOOTSTRAP_UV_VERSION`、CI 所用版本和本页缓存路径。运行 `node --test scripts/tests/uv-bootstrap.test.mjs` 检查离线逻辑，Windows CI 还会在没有系统 uv 的条件下验证真实下载。
