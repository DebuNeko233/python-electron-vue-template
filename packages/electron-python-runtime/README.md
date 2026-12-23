# electron-python-runtime

这里负责 Electron 窗口、IPC、Python 启停和事件流。包内不导入项目的 Vue 页面、Python 模块或产品配置。业务项目只在主进程传入配置，在预加载脚本安装桥接。

## 接入

包以 ESM TypeScript 源码分发。将 `electron-python-runtime` 加入 electron-vite 主进程与预加载的打包范围，在应用安装 Electron、ws 及按需导入的 electron-updater。主进程例子假定已计算出 `preload` 和 `renderer` 的绝对路径。

```ts
import { startDesktop } from 'electron-python-runtime/main'

startDesktop({
  project: 'my_backend',
  developmentDataDirectory: '.my-app',
  developmentUrl: process.env.ELECTRON_RENDERER_URL,
  renderer,
  preload,
  windows: {
    main: { width: 1100, height: 760, permissions: ['request', 'retry', 'events', 'binary', 'openWindow'] },
    settings: { width: 680, height: 600, permissions: ['openLogs'] },
  },
})
```

预加载入口调用 `import { installDesktopBridge } from 'electron-python-runtime/preload'` 导出的 `installDesktopBridge()`。渲染端使用 `import type {} from 'electron-python-runtime/bridge'` 引入 `window.desktop` 类型。渲染器无权获取 IPC 对象、Python 地址或会话令牌。

## 进程与事件

- 开发期只连接本机 8765 端口，不接管外部 Python 的进程。发布后从 `resources/backend/manifest.json` 读取相对路径 `python`，运行 `python -IB -m my_backend`。外部资源位于 `resources/backend/assets`，通过 `APP_RESOURCE_DIR` 传给 Python。
- HTTP 健康检查验证 `status`、`version`、模块名 `project` 和协议号 `protocol: 1`。开发端口的身份字段用于发现误连。发布版额外使用随机会话和独立的关停令牌。退出时只回收本次启动的子进程。
- 订阅 `desktop.backend.onState` 并取一次 `state()` 初始快照。分别检查 `process`、`http` 和 `websocket`。启动或健康检查失败后可读取 `diagnostics()` 并由授权窗口调用 `retry()`。
- 各窗口共享 `/ws/events`，先确认 `system.connected` 的项目与协议。首次消息等待 5 秒，后续连续 25 秒没有有效消息时重连。重连前重新验证 HTTP。未登录时只轮询健康检查。
- `onEvent` 接收结构化事件，`onBinary((bytes, skipped) => ...)` 接收最多 8 MiB 的原始帧。每个窗口有一帧等待确认，另保留最新一帧，`skipped` 统计被覆盖的中间帧。适合预览，完整数据请在 Python 侧持久化。组件卸载时调用订阅函数返回的清理函数。

## 权限与扩展

`desktop.system.openWindow('settings')` 会打开或聚焦同一设置窗口，页面据 `#settings` 切换视图。权限与已登记窗口的顶级 frame 绑定。所有已登记窗口都可读状态和诊断、写受限日志、关闭自身。按需授予 `openWindow`、`selectFile`、`openLogs`、`request`、`retry`、`events` 和 `binary`。请求只允许 GET 或 POST 到本地 `/api/` 路径。业务 API 仍应在 Python 端授权。

启用账号后，主进程在登录前重新校验后端，并仅在内存中保留用户令牌。选择文件需要 `desktop.files`，打开日志需要 `desktop.logs`。主进程向 Python 确认当前账号及权限。对话框关闭后会重新核验会话。

只将受信任、静态导入的 `DesktopPlugin` 传入 `plugins`。每个插件需提供唯一 `name` 和 `setup({ openWindow, state })`，可返回同步清理函数，退出时逆序执行。插件拥有主进程权限。发布更新由业务入口在 `onReady` 中按需调用 `electron-python-runtime/update` 的 `initUpdater`。冒烟测试不会自动运行插件或更新检查。

崩溃转储默认仅保存在 Electron 的 `crashDumps` 目录，禁用上传。设置 `crashReports: false` 可关闭运行时的崩溃收集。应用日志位于用户数据目录下的 `data/logs/electron.log`。
