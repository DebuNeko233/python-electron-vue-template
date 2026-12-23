# 查看和编写日志

排查窗口、IPC 或 Python 启动问题时先看 `electron.log`。接口报错或后台任务异常时再对照 `backend.log`。记录发生时间和操作 ID，有助于在两个文件中找到同一次操作。

## 找到日志文件

| 运行方式 | Electron 主进程和 Vue | Python |
| --- | --- | --- |
| 开发 | `userData/data/logs/electron.log` | `%USERPROFILE%\.python-electron-vue-sample\logs\backend.log` |
| 发行包 | `userData/data/logs/electron.log` | `userData/data/logs/backend.log` |

`userData` 是 Electron 的 `app.getPath('userData')`，实际位置受系统用户和应用名影响。上表列出默认值。单独启动 Python 并设置 `APP_DATA_DIR` 时，后端使用该目录下的 `logs/`。

两个预设均可从设置窗口打开日志目录。启用账号后需要 `desktop.logs` 权限。开发时也可以在 Electron 开发工具的 Console 中运行下列任一行。

```js
await window.desktop.system.openLogs('electron')
await window.desktop.system.openLogs('python')
```

在打开的目录中启动 PowerShell，按文件选择命令。

```powershell
Select-String -Path .\electron.log -Pattern 'ERROR|WARN'
Get-Content .\backend.log -Tail 30 -Wait
```

按 `Ctrl+C` 停止跟踪。Electron 时间戳为 UTC，Python 默认使用本地时间，对照前请先统一时区。

Electron 默认启用本地崩溃报告且关闭自动上传。崩溃转储由 Electron 管理，可能包含进程内存中的敏感数据。调试时用 `app.getPath('crashDumps')` 在主进程定位，在 `startDesktop` 传入 `crashReports: false` 可以关闭此功能。

## 添加一条可定位的日志

**Vue** 使用[日志服务](../src/renderer/src/services/logger.ts)。下面的导入路径适用于 `src/renderer/src/views/` 下的组件。

```ts
import { createLogger } from '../services/logger'

const log = createLogger('ExportView')
log.info('Export started')
```

主进程收到消息后添加 `[renderer:ExportView]` 前缀。模块名使用固定字符串，长度 1 至 40 个字符，英文字母开头，其余可用英文字母、数字、下划线、点和短横线。只接收 `info`、`warn`、`error` 和 1 至 1000 字符的单行消息。IPC 校验会拒绝控制字符，调用方仍须自行脱敏。

**Electron 主进程**由[日志模块](../packages/electron-python-runtime/src/logging.ts)接管三个控制台方法，同时写入终端和文件。

```ts
console.info('[Export] Window ready')
console.warn('[Export] Retrying connection')
console.error('[Export] Destination unavailable')
```

**Python** 使用 [Loguru 配置](../packages/python-desktop-runtime/src/python_desktop_runtime/logging.py)。下面的例子只记录已完成的行数和内部任务 ID。

```python
from loguru import logger

def report_export(job_id: int, rows: int) -> None:
    logger.info("export.completed job_id={} rows={}", job_id, rows)
```

## 控制写入量和敏感信息

- 正常开始、结束用 `info`。可恢复的重试用 `warn`，Python 用 `warning`。操作最终失败用 `error`。只在确认异常信息适合落盘后，才在 Python 的 `except` 内使用 `logger.exception`。
- 进度通过[事件通道](communication.md)更新界面。避免每一帧、每次心跳、每次进度变化都写文件。
- 记录数量、耗时、状态和非敏感关联 ID。不要写入用户输入、文件原始路径、请求正文、Cookie、认证头、`x-user-token`、`APP_SESSION_TOKEN` 或 `APP_CONTROL_TOKEN`。共享前复查错误堆栈并脱敏。

`electron.log` 超过约 5 MiB 后轮转，保留一份 `.1` 备份。Python 文件从 INFO 级别开始记录，通过队列写入，按 10 MB 轮转，保留 7 天。开发时也可以在 Python 终端查看 DEBUG 信息。

调整日志后运行 `pnpm test:backend`、`pnpm typecheck`。Windows 的 `pnpm build` 还会验证页面通过 Preload 和主进程后，日志确实写入了 `electron.log`。
