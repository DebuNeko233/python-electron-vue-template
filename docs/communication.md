# 通信契约

## 选择通道

| 需求 | 入口 | 适合传递 |
| --- | --- | --- |
| 请求一次计算、查询权威状态 | `window.desktop.backend.request` | 小型 JSON 请求与响应 |
| 接收进度、通知和连接事件 | `useBackendEvent(listener)` | 实时变化，重连后需补查 |
| 接收计算结果的二进制帧 | `useBinaryFrame(listener)` | 允许跳帧的实时预览 |
| 查询和订阅运行状态 | `window.desktop.backend.state()`、`onState(listener)` | 进程、HTTP、WebSocket、账号和权限 |
| 选择文件、打开日志目录、关闭窗口 | `window.desktop.system` | Main 明确授权的桌面能力 |

页面使用 [Preload](../packages/electron-python-runtime/src/preload.ts) 暴露的 [DesktopBridge](../packages/electron-python-runtime/src/bridge.ts)。不要在 Vue 里拼接端口和令牌，或把整个 `ipcRenderer` 暴露给页面。

## HTTP

在渲染进程中通过服务函数调用。下面这条请求适用于两个预设。

```ts
type Health = {
  status: 'ready'
  version: string
  project: string
  protocol: 1
  accounts: boolean
}

export function readHealth() {
  return window.desktop.backend.request<Health>('GET', '/api/health')
}
```

- Main 只接收 `GET` 和 `POST`。路径必须从 `/api/` 开始，后面只能有英文字母、数字、下划线、短横线和斜杠。不能传完整 URL、查询串或相对路径。
- `GET` 省略请求体。`POST` 请求体按 JSON 序列化，长度上限为 65,536 个 JavaScript 字符串代码单元。文件和大数据应另行设计传输方式。
- 首次请求可等待就绪握手。发出业务请求后超时为 15 秒。非成功响应会抛错，调用方要处理失败。长计算适合返回任务 ID，再单独查状态。
- 泛型只描述 TypeScript 预期，输入由 Python 路由校验。涉及重要状态时还应验证响应内容。

主进程通过 `GET /api/health` 检查状态、项目标识 `sample_backend`、协议版本和非空应用版本。`accounts` 指示是否需要登录。HTTP 和 WebSocket 握手携带 `x-desktop-project`，Python 拒绝不匹配的值。默认开发配置允许省略此头，本机可直接查看 [OpenAPI 文档](http://127.0.0.1:8765/docs)。发行版由 Main 额外加入 `x-session-token`。`POST /internal/shutdown` 另用 `x-control-token`，仅由 Main 管理，页面无法通过业务请求访问。

## 登录和权限

默认关闭账号。先根据[后端指南](../backend/README.md)在本机创建账号，再在业务入口启用 `create_app(accounts=True)`。启用后，健康检查和登录无需用户令牌，内部停机沿用控制令牌。其他 API、自动生成的文档和 WebSocket 都需要有效账号。

- `POST /api/accounts/login` 接收 `username`、`password`。主进程保留用户令牌并为后续请求添加 `x-user-token`，页面只收到 `username` 和 `permissions`。30 秒内验证失败 5 次后会返回 429。
- `GET /api/accounts/me` 读取当前账号，`POST /api/accounts/logout` 注销。登录成功后才连接事件流。会话有效期 8 小时，注销、过期或后端重启后需重新登录。
- 业务路由按需使用 `Depends(require_permission("report.read"))`。开启账号后，Main 还会为打开日志和选择文件分别检查 `desktop.logs` 和 `desktop.files`。页面隐藏按钮只能改善体验，实际授权由 Main 和 Python 执行。

## WebSocket

Main 连接 `/ws/events` 并向页面转发事件。Python 产生消息时提供事件名和数据，事件中心添加 `sequence`。

```python
await request.app.state.events.publish("report.ready", {"id": report_id})
```

在 Vue 组件的 `<script setup>` 中订阅，组件卸载时自动取消。使用下方代码时，将导入路径调整为相对于当前组件的位置。

```ts
import { useBackendEvent } from '../composables/useBackendEvents'

useBackendEvent(({ event, data }) => {
  if (event === 'report.ready' && typeof data.id === 'string') {
    // 按 ID 查询业务状态
  }
})
```

连接后 Main 检查首条 `system.connected` 中的 `data.project` 和 `data.protocol`。`system.heartbeat` 用于保持连接。序号在 Python 进程内递增，可能跳号，进程重启后会重新计数。事件不写入历史库。单个客户端队列超过 64 条或 16 MiB，或一次发送超过 2 秒时，服务端尝试以 `1013` 关闭该连接。重连后应查询相关 HTTP 接口，不要用界面上的事件列表推断任务是否完成。

## 二进制帧

Python 调用 `await request.app.state.events.publish_binary(payload)`，在同一条 WebSocket 发送 1 字节至 8 MiB 的原始二进制帧。JSON 事件按 UTF-8 计也不得超过 8 MiB，且不允许 `NaN` 和无穷值。文本和二进制帧共用队列容量。

```ts
import { useBinaryFrame } from '../composables/useBackendEvents'

useBinaryFrame((frame, skipped) => {
  // frame 是 Uint8Array，按业务协议解析。skipped 表示 Main 因页面积压跳过的帧数。
})
```

直接调用 `window.desktop.backend.onBinary(listener)` 时需在离开页面时调用返回的取消订阅函数。Main 会合并尚未发往同一窗口的帧。无损记录应在 Python 侧单独保存。需要跨 Python 进程传输时，参考[共享内存示例](../packages/python-desktop-runtime/README.md)。

通用事件会广播给所有已连接的订阅者。敏感结果应通过有权限检查的 HTTP 接口获取。

## 示例版独有接口

| 请求 | 用途 |
| --- | --- |
| `POST /api/echo` | 发送 `{"message":"hello"}`，接收原文及来源。输入长度 1–500 |
| `POST /api/tasks/demo` | 创建任务，返回 `task_id` 和 `status` |
| `GET /api/tasks/{job_id}` | 查询 `status` 和 `progress`，不存在时返回 404 |
| `POST /api/tasks/{job_id}/cancel` | 等待取消完成，返回当前任务状态 |

任务事件包括 `task.progress`、`task.completed`、`task.cancelled`。按 `data.task_id` 过滤。后端保留运行中的任务和最近结束的 100 个任务。旧记录被回收或后端重启后可能返回 404。

## 新增桌面权限

先在 [Main 入口](../src/main/index.ts) 确认需要授权的窗口。主窗口调用 `window.desktop.system.openWindow('settings')` 可打开设置窗口。设置窗口只获额外的日志目录权限，不能发起业务请求。

新增通用能力时，在 `packages/electron-python-runtime/src/` 下的 `bridge.ts` 声明最小参数和返回值，`preload.ts` 定向转发，`ipc.ts` 和 `windows.ts` 校验来源、授权与参数。最后在 Vue 服务层包装调用。补上拒绝非法参数和未授权窗口的测试，打包后检查真实窗口行为。
