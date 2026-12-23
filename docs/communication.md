# 通信契约

## 选择通道

| 需求 | 入口 | 适合传递 |
| --- | --- | --- |
| 请求一次计算、查询权威状态 | `window.desktop.backend.request` | 小型 JSON 请求与响应 |
| 接收进度、通知和连接事件 | `useBackendEvent(listener)` | 实时变化，重连后需补查 |
| 选择文件、打开日志目录、关闭窗口 | `window.desktop.system` | Main 明确授权的桌面能力 |

页面使用 [Preload](../src/preload/index.ts) 暴露的 [DesktopBridge](../src/shared/bridge.ts)。不要在 Vue 里拼接端口和令牌，或把整个 `ipcRenderer` 暴露给页面。

## HTTP

在渲染进程中通过服务函数调用。下面这条请求适用于两个预设。

```ts
type Health = { status: 'ready', version: string }

export function readHealth() {
  return window.desktop.backend.request<Health>('GET', '/api/health')
}
```

- Main 只接收 `GET` 和 `POST`。路径必须从 `/api/` 开始，后面只能有英文字母、数字、下划线、短横线和斜杠。不能传完整 URL、查询串或相对路径。
- `GET` 省略请求体。`POST` 请求体按 JSON 序列化，长度上限为 65,536 个 JavaScript 字符串代码单元。文件和大数据应另行设计传输方式。
- 首次请求可等待就绪握手。发出业务请求后超时为 15 秒。非成功响应会抛错，调用方要处理失败。长计算适合返回任务 ID，再单独查状态。
- 泛型只描述 TypeScript 预期，输入由 Python 路由校验。涉及重要状态时还应验证响应内容。

开发模式可查看本机 [OpenAPI 文档](http://127.0.0.1:8765/docs)。发行版由 Main 在 HTTP 与 WebSocket 握手中加入 `x-session-token`。`POST /internal/shutdown` 另用 `x-control-token`，仅由 Main 管理，页面无法通过业务请求访问。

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

`system.connected` 表示新连接建立。`system.heartbeat` 用于保持连接。序号在 Python 进程内递增，可能跳号，进程重启后会重新计数。事件不写入历史库。单个客户端队列满 64 条或一次发送超过 2 秒时，服务端尝试以 `1013` 关闭该连接。重连后应查询相关 HTTP 接口，不要用界面上的事件列表推断任务是否完成。

## 示例版独有接口

| 请求 | 用途 |
| --- | --- |
| `POST /api/echo` | 发送 `{"message":"hello"}`，接收原文及来源。输入长度 1–500 |
| `POST /api/tasks/demo` | 创建任务，返回 `task_id` 和 `status` |
| `GET /api/tasks/{job_id}` | 查询 `status` 和 `progress`，不存在时返回 404 |
| `POST /api/tasks/{job_id}/cancel` | 等待取消完成，返回当前任务状态 |

任务事件包括 `task.progress`、`task.completed`、`task.cancelled`。按 `data.task_id` 过滤。后端保留运行中的任务和最近结束的 100 个任务。旧记录被回收或后端重启后可能返回 404。

## 新增桌面权限

先确定最小参数、返回值和允许的操作。在 `src/shared/bridge.ts` 声明，在 `src/preload/index.ts` 做定向转发，在 `src/main/index.ts` 校验来源和参数，最后在 Vue 服务层包装调用。补上拒绝非法参数的测试，打包后检查真实窗口行为。
