# 分开调试 Python 和 Electron

以下命令在项目根目录的 PowerShell 中执行。首次运行先用 `pnpm install` 安装前端依赖。准备好 Node.js 22.12+ 和 pnpm 即可，开发脚本会按需[获取 uv](uv-bootstrap.md)、Python 和 Electron。

## 选择启动方式

| 需求 | 命令 | 如何停止 |
| --- | --- | --- |
| Windows 日常开发 | `pnpm dev` 打开两个终端 | 分别在对应终端按 `Ctrl+C` |
| 在一个终端查看两端输出 | `pnpm dev:combined` | 按 `Ctrl+C`，或等一端退出后由启动器清理另一端 |
| 保持后端运行，反复重启桌面窗口 | 依次运行下面两步 | 两端独立停止 |

同一时间只启动一份开发后端。非 Windows 系统的 `pnpm dev` 默认使用单终端模式。

## 1. 在终端 A 启动 Python

```powershell
pnpm dev:backend
```

等服务开始监听后，保留终端 A。在终端 B 检查后端是否就绪。

```powershell
Invoke-RestMethod http://127.0.0.1:8765/api/health | Select-Object status,project,protocol,version,accounts
```

两个预设都应返回 `status=ready`、`project=sample_backend`、`protocol=1` 和非空版本。`accounts` 默认为 `false`，此时可打开 [FastAPI 文档](http://127.0.0.1:8765/docs) 查看接口。启用账号后文档也需要身份验证。修改业务 Python 源码会触发重载。

## 2. 在终端 B 启动桌面窗口

```powershell
pnpm dev:frontend
```

此命令检查 Electron 可执行文件，再启动 electron-vite。请在 **Electron 窗口**中验证功能。直接打开 Vite 的网页地址没有 Preload 注入的 `window.desktop`，无法验证桌面通信。

现在可以单独关闭并重启 Electron，终端 A 的 Python 会继续运行。调试结束后回到终端 A 按 `Ctrl+C`。如果健康检查通过但窗口仍然离线，见[故障排查](troubleshooting.md)。

## 在 IDE 中直接调试 Python

先在根目录运行 `pnpm run setup` 同步开发环境。在 IDE 里将解释器设为 `backend/.venv/Scripts/python.exe`（macOS 和 Linux 为 `backend/.venv/bin/python`），工作目录设为 `backend/`，运行模块 `sample_backend`，参数填 `--dev`。若系统已安装 uv，也可用下面的命令代替终端 A。

```powershell
cd backend
uv run python -m sample_backend --dev
```

直接执行 `main.py` 会丢失包内相对导入所需的上下文。省略 `--dev` 会进入[发行版托管模式](architecture.md)，由系统分配端口，开发窗口无法通过 8765 连接。
