# python-desktop-runtime

Python 3.10+ 的本地 FastAPI 运行时。它只依赖应用传入的项目标识、目录和业务路由，不依赖特定的桌面应用。协议版本为 1。默认不创建账号和数据库，计算进程只在首次调用时启动。

## 独立使用

将本包通过 uv 路径依赖或本地 wheel 安装到业务环境。业务模块 `my_app/main.py` 可按以下方式创建应用。

```python
from python_desktop_runtime.application import create_desktop_app

app = create_desktop_app(project="my_app", title="My App", version="1.0.0")
```

在 `my_app/__main__.py` 保留一个明确的入口函数。

```python
from python_desktop_runtime.server import run


def main():
    run("my_app.main:app")


if __name__ == "__main__":
    main()
```

执行 `python -m my_app --dev` 启用本机开发服务与重载。托管模式由 Electron 启动，后端写出 PID、会话 ID 和动态端口，并监视父进程。`APP_DATA_DIR` 优先于创建应用时的 `directory`。两者都没有时使用用户主目录下的 `.my_app`。

主进程使用 `GET /api/health` 和 `system.connected` 中的 `project`、`protocol` 核对项目。`x-desktop-project` 存在但不匹配时，HTTP 和 WebSocket 都会被拒绝。发行版还需要 `x-session-token`。内部停机使用单独的 `x-control-token`。业务代码不应读取或转发这两个令牌。

## 数据库和设置

传入 `storage=True` 后，应用在数据目录创建 `desktop.sqlite3`。可通过 `request.app.state.store` 访问 `DesktopStore`。设置值必须可序列化为 JSON。SQLite 事务属于同步操作，适合在 FastAPI 同步路由中使用，异步路由可通过 `asyncio.to_thread` 调用。

```python
from fastapi import Request

@app.post("/api/settings/defaults")
def defaults(request: Request):
    store = request.app.state.store
    store.set("report", {"format": "csv"})
    with store.transaction() as db:
        db.execute("CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY)")
    return store.get("report")
```

事务正常结束时提交，出现异常时回滚。数据库文件没有整体加密，不要把令牌或密码写到普通设置项中。桌面主题、语言等偏好由 Electron 独立管理。

## 账号与权限

传入 `accounts=True` 同时启用 SQLite 和登录校验。运行时不预置用户。停机后用目标环境的解释器运行下述命令，传入实际数据目录下的数据库。输入 12–256 个字符的口令，`--grant` 可重复传入。

```powershell
python -m python_desktop_runtime.admin ./desktop.sqlite3 analyst --grant report.read
```

需要撤销该本地用户时，在停机后执行 `python -m python_desktop_runtime.admin ./desktop.sqlite3 analyst --remove`。此命令会删除账号。应限制数据目录的系统访问权限。此功能不能阻止具有本地文件写入权限的操作者修改数据库。

- `POST /api/accounts/login` 接收 `username` 和 `password`。口令使用独立随机盐和 scrypt 存储。单个后端统一限制登录失败次数，30 秒内失败 5 次后返回 429。
- 账号令牌由 Electron 主进程保存。HTTP 和 WebSocket 均通过 `x-user-token` 提交。`GET /api/accounts/me` 返回账号名与权限。`POST /api/accounts/logout` 撤销令牌并关闭对应事件流。令牌有效期为 8 小时，重启后失效。
- 默认所有登录用户可访问业务路由。如需限制某项操作，使用 `Depends(require_permission("report.read"))`。未启用账号时，显式要求权限的路由仍拒绝访问。
- 通用事件流向所有已认证客户端广播，涉密结果按权限通过 HTTP 读取。自定义长连接应自行管理在连接期间的权限变化。

## 可信插件

插件是显式注册的 Python 模块，具有进程内代码权限。应用只加载自己审核过的代码。使用路由的生命周期上下文管理启动和关闭资源。

```python
from fastapi import APIRouter, Depends
from python_desktop_runtime.accounts import require_permission
from python_desktop_runtime.application import DesktopPlugin, create_desktop_app

reports = APIRouter()

@reports.get("/summary", dependencies=[Depends(require_permission("report.read"))])
async def summary():
    return {"count": 0}

app = create_desktop_app(
    project="my_app", title="My App", version="1.0.0", accounts=True,
    plugins=[DesktopPlugin("reports", reports)],
)
```

最终路径为 `/api/plugins/reports/summary`。同一应用内插件名必须唯一。若整个插件需要相同权限，可指定 `DesktopPlugin("reports", reports, permission="report.read")`。

## 调度与进程池

`request.app.state.scheduler` 提供应用级 `TaskScheduler`。默认最多 64 个已命名任务、2 个计算进程。使用 `workers` 调整进程池。周期任务在上一次执行完成后开始计算下次间隔，不会重入。任务在内存中运行，退出时自动取消，重启后需重新注册。

```python
import math

async def start_refresh(request):
    scheduler = request.app.state.scheduler
    events = request.app.state.events

    async def refresh():
        value = await scheduler.compute(math.factorial, 10)
        await events.publish("refresh.done", {"value": value})

    scheduler.schedule("refresh", refresh, delay=1, every=60)
    # 停止时使用 await scheduler.cancel("refresh")
```

`compute` 使用 spawn 子进程。传入可导入的模块级函数和可序列化的参数。取消等待不能中断已经执行的原生计算。长时间运算需自行分块并检查停止信号。任务失败时对应的可等待对象抛出异常，并停止后续周期。

## 共享内存与二进制帧

`SharedFrameRing` 使用 Python multiprocessing 共享内存和进程锁。父进程创建后，在 `spawn` 启动子进程时将实例作为参数传入。它不直接映射到 Electron。读取产生不可变快照，适合交给 `publish_binary`，避免把二进制数据编码成 JSON。

```python
from python_desktop_runtime.frames import SharedFrameRing

ring = SharedFrameRing(slots=16, frame_bytes=65536)

async def send_latest(events, cursor):
    frame = ring.read(after=cursor, latest=True)
    if frame is None:
        return cursor
    await events.publish_binary(frame.data)
    return frame.sequence

# 生产进程调用 ring.write(payload)，消费端从 cursor = 0 开始。
```

不传 `latest=True` 时按序读取仍可用的最早一帧，`frame.dropped` 是已跳过的帧数。容量满会覆盖旧帧，不适合直接当作无损存档。`/ws/events` 发送 JSON 文本和独立二进制帧。每帧 1 字节至 8 MiB，文本按 UTF-8 计且不允许 NaN 或无穷值。每个客户端最多排队 64 条消息、16 MiB 文本和二进制数据（合计），发送超时或溢出时关闭慢连接。重连应通过业务 HTTP 查询关键状态。

## 测试与构建

在这个包目录运行 `uv run --isolated pytest -q tests` 和 `uv build --wheel`。测试包含账号失效、权限检查、插件、二进制帧、跨进程共享内存及进程池。部署到 Windows 时，还需用真实应用验证随包解释器、进程退出与外部硬件。
