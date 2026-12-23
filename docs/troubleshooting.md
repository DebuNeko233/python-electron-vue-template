# 按症状排查故障

先确定问题发生在**开发窗口**还是**发行包**。只有开发模式固定使用 `127.0.0.1:8765`。发行版由 Electron 启动独立 Python，在动态端口完成握手，不能用开发端口判断是否在线。

## 创建或启动时遇到问题

| 现象 | 下一步 |
| --- | --- |
| 创建时提示目录非空 | 选用新目录或空目录。要改已有项目，在其根目录运行 `pnpm project:info` 检查当前配置，再运行 `pnpm configure` |
| 生成后的窗口只有标题和连接状态 | `minimal` 预设只保留基础页面与连接状态。看到“HTTP 就绪”和“WebSocket 在线”即可开始开发。需要示例时用 `demo` 在另一个目录创建项目 |
| 修改显示名后找不到旧数据 | 应用名称可能改变 Electron 的用户数据目录。配置命令不迁移数据。先核对原显示名与[数据目录](logging.md)，不要删除原目录 |
| `pnpm dev` 没有打开两个终端 | 在 Windows 尝试 `pnpm dev:combined` 查看第一条错误。也可[手动启动两端](manual-start.md)，区分启动器错误和应用错误 |
| `Electron uninstall` 或打不开窗口 | 在根目录依次执行 `pnpm install`、`pnpm electron:setup`、`pnpm dev:frontend`。下载失败时检查 GitHub Releases 或代理设置 |
| 找不到 `uv` | 从根目录运行 `pnpm python:info`。若能输出解释器路径，继续使用项目脚本即可。下载错误见 [uv 引导](uv-bootstrap.md) |
| `attempted relative import with no known parent package` | 在根目录用 `pnpm dev:backend`，或从 `backend/` 运行 `uv run python -m sample_backend --dev`。避免单独执行 `main.py` |
| 切换 Python 时提示文件被占用 | 先停止本项目的开发后端、测试进程和 IDE 调试器，再执行[版本切换](dependencies.md)。`python:use` 会删除并重建开发虚拟环境 |

## 开发窗口显示 Python 离线

在另一个 PowerShell 窗口执行以下检查。

```powershell
Get-NetTCPConnection -State Listen -LocalPort 8765 -ErrorAction SilentlyContinue
Invoke-RestMethod http://127.0.0.1:8765/api/health | Select-Object status,project,protocol,version,accounts
```

- **没有监听进程**。检查 Python 终端的第一条异常。若后端尚未启动，回到项目根目录运行 `pnpm dev:backend`。
- **已有监听进程但返回内容不符**。对照 `project=sample_backend`、`protocol=1` 以及非空版本号。若多个项目共用相同的 Python 模块名，还要用 `OwningProcess` 核对进程。先在旧项目终端正常停止服务，再启动当前项目。
- **当前后端返回 `ready`**。在 Electron 窗口点击“重新连接”。若只打开了 Vite 网页，改用 `pnpm dev:frontend` 打开桌面窗口。

开发时关闭单独启动的 Electron 后，Python 仍在运行是正常行为。在后端终端按 `Ctrl+C` 停止它。

## 已连接但业务功能失败

| 现象 | 检查 |
| --- | --- |
| `window.desktop` 不存在 | 确认运行在 Electron 内，检查 Preload 是否成功加载 |
| `Invalid API path` 或 `Invalid API request` | 只传 `GET` 或 `POST` 及 `/api/...` 路径。避免完整 URL 和查询串 |
| `Request too large` | 检查序列化后的 JSON 是否超过 65,536 个字符。大文件通过专用业务接口处理 |
| `pnpm demo:remove` 提示文件已修改 | 先核对提示中的文件是否已加入业务代码。保留改动，手动拆分业务与示例，避免直接覆盖文件或改写校验值 |
| 删除示例后出现 404 或导入错误 | 检查页面引用、FastAPI 路由注册和测试是否仍调用旧示例。保留 `GET /api/health`，然后运行 `pnpm check` 和 `pnpm dev` |
| HTTP 就绪但 WebSocket 离线 | `accounts=true` 时先登录。已登录则检查首条 `system.connected` 中的项目标识、协议版本和心跳。连接恢复后重新查询状态 |
| 登录受限或桌面按钮不可用 | 账号连续验证失败后等待 30 秒再试。按[账号说明](../backend/README.md)核对授权，打开日志和选择文件分别需要 `desktop.logs`、`desktop.files` |
| 实时更新丢失或重复 | 检查事件名、订阅和组件卸载时的取消订阅。WebSocket 不重放历史，重连后通过 HTTP 查询最新状态 |

先用[通信协议](communication.md)对照请求和响应，避免通过关闭 IPC 校验或让 Vue 直接连接 Python 来绕过错误。

## 开发正常，Windows 构建或发行包失败

| 现象 | 下一步 |
| --- | --- |
| 找不到 MSVC 或 Windows SDK | 安装 Visual Studio Build Tools 的 C++ 桌面开发工作负载和 Windows SDK。临时用 `pnpm build:plain` 排查与编译器无关的问题 |
| `EPERM`、目录被锁定 | 关闭正在运行的发行包和占用文件的程序，等待其他构建或清理命令退出再重试 |
| DLL 缺失、版本不符或加载外部 Python | 核对 `backend/.python-version`、构建日志中的实际 DLL 路径和 `resources/backend/manifest.json`，重新构建完整目录。不要从其他解释器单独复制 DLL |
| 移到另一台电脑后无法启动 | 确认整个 `win-unpacked/` 都已复制。核对运行时、原生依赖、驱动和模型是否齐全。按[成品复查步骤](portable-build.md)分别测试 Python 和 Electron |
| 关闭发行包后仍有 Python | 先核对进程是否由当前 EXE 启动，再在构建机运行 `node scripts/smoke/parent-exit.mjs` 复查父进程退出处理 |

需要反馈问题时，附上触发命令、开发或发行模式、版本、第一条报错，以及同一时间段的[脱敏日志](logging.md)。无需上传整个工作目录。
