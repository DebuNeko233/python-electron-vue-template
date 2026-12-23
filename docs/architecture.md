# 运行架构

## 一次请求经过哪里

```mermaid
flowchart TD
  V[Vue 页面] -->|受限方法| P[Preload]
  P -->|IPC| M[Electron Main]
  M -->|HTTP| F[FastAPI]
  F -->|WebSocket| M
  M -->|状态与事件| P
  P -->|通知| V
  M -->|文件对话框与日志目录| D[桌面系统]
```

Vue 负责交互和展示。Preload 只暴露 [DesktopBridge](../packages/electron-python-runtime/src/bridge.ts) 声明的方法。Main 检查调用窗口、主帧和参数，管理桌面权限及 Python 连接。FastAPI 用路由处理输入，服务模块处理业务。新增 HTTP 路由一般无需修改 IPC，新增桌面权限需要逐层审核。

## 框架和业务如何组合

脚手架只在创建或升级时使用。生成项目在 `packages/` 中保留两个本地运行时。业务入口和配置保存在应用目录，修改业务无需编辑运行时。

- [桌面入口](../src/main/index.ts) 调用 `startDesktop` 并注册主窗口和设置窗口。前者可发出 API 请求、订阅事件和打开文件选择器，后者只获额外的日志目录权限。状态读取和关闭当前窗口是基础能力。
- [Python 入口](../backend/src/sample_backend/__main__.py) 指定要加载的应用。[业务工厂](../backend/src/sample_backend/main.py) 选择服务并注册路由。SQLite、登录、插件、任务调度、计算进程池和共享内存的用法见 [Python 运行时](../packages/python-desktop-runtime/README.md)。
- [Vue 应用](../src/renderer/src/App.vue) 按窗口和登录状态选择页面。`RuntimeBar` 将 Python 进程、HTTP 和 WebSocket 分开显示。开发时 Python 显示“独立进程”，HTTP 就绪后仍可能需要登录才能订阅事件。

## 后端由谁启动

| 阶段 | 开发模式 | 发行版 |
| --- | --- | --- |
| 启动 | 开发终端单独启动 Python，监听 `127.0.0.1:8765` | Main 读取随包清单，启动独立 Python，由系统分配端口 |
| 就绪 | Main 请求 `GET /api/health` 并检查项目标识和协议版本，服务未启动时可重连 | Python 写入就绪文件，Main 核对 PID、会话 ID、端口并执行健康检查 |
| 断线 | 后端可独立重启。若失败，检查开发终端后点击重新连接 | 进程仍在时重连事件流，进程已退出时报告失败，点击重试启动新会话 |
| 退出 | Electron 不终止外部 Python。单终端模式由开发启动器回收它启动的进程组 | 先关闭事件流、取消旧请求，再用单独控制令牌请求停机。超时只清理自己启动的子进程 |

托管 Python 同时监视父进程，即使 Electron 被强制结束也能退出。详见 [Python 服务入口](../packages/python-desktop-runtime/src/python_desktop_runtime/server.py)及[成品验证](portable-build.md)。

## 并发和恢复

- [BackendManager](../packages/electron-python-runtime/src/backend-manager.ts) 让首次请求等待同一轮启动。退出或重试会中止旧会话的请求，新的会话不接收旧响应。写请求不会自动重放。
- [EventStream](../packages/electron-python-runtime/src/event-stream.ts) 在主进程共享一条 WebSocket。连接中断后指数退避，最长间隔 10 秒。每次重新连接，页面应通过 HTTP 查询业务当前状态。
- [EventHub](../packages/python-desktop-runtime/src/python_desktop_runtime/event_hub.py) 为每个客户端单独排队，单次广播只序列化一次。每个连接有独立的写入协程，慢连接不会阻塞其他客户端。
- [useBackendConnection](../src/renderer/src/composables/useBackendConnection.ts) 先订阅再读取状态。在此期间若有新通知，忽略过期快照和诊断结果。
- [useBackendEvents](../src/renderer/src/composables/useBackendEvents.ts) 分开处理业务事件与日志展示。业务监听逐条接收，显示列表在下一帧更新，保留最新 12 条。

要交付的业务如果需要跨进程重启恢复状态，应在 Python 侧显式持久化。示例任务只保存在内存中。进程通信细节见[通信契约](communication.md)，文件和数据目录见[日志指南](logging.md)。
