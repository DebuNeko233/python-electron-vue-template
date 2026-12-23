# 给桌面应用添加页面

精简版从 [HomeView.vue](../src/renderer/src/views/HomeView.vue) 开始。保留 `<slot />`，在它下方添加自己的组件。使用示例版时，先跑通通信，再按[移除示例](remove-demo.md)切换首页。连接、登录和设置由 [App.vue](../src/renderer/src/App.vue) 管理，两种版本共用。

## 哪些时候可以发请求

首次验证后端前，应用只显示连接状态。后端启用 `create_desktop_app(..., accounts=True)` 时，用户还需登录才能进入工作区。主进程持有会话令牌，Vue 从 `state.account` 和 `state.permissions` 读取用户名和权限。退出登录会卸载工作区，清空组件内的业务状态。

首页接收 `status` 和 `state` 两个属性。`status` 兼容现有页面，`state` 提供以下信息。

| 要判断的情况 | 判断条件 | 页面如何处理 |
| --- | --- | --- |
| 可发送业务请求 | `state.http === 'ready'` 且已进入工作区 | 开启需要请求的按钮，处理接口返回的错误 |
| 实时数据更新中 | `state.websocket === 'connected'` | 断线时保留最后的结果，并提示可能已过期。重连后查询最新快照 |
| Python 由外部启动 | `state.process === 'external'` | 需要重启时检查启动 Python 的终端 |
| 无法连接后端 | `status === 'offline'` 或 `status === 'failed'` | 查看错误信息，修复问题后在主窗口点击“重新连接” |

业务接口请在 Python 端单独检查权限。文件选择和打开日志还会经过主进程检查。后端就绪后，启用账号的项目分别要求 `desktop.files` 和 `desktop.logs`。页面可调用 [allowsDesktop](../src/renderer/src/services/desktop.ts) 控制按钮是否可用。

## 给页面添加中英文文案

点击主窗口的“设置”，可以切换语言和主题、查看连接诊断。再次点击会聚焦已有的设置窗口。默认使用简体中文并跟随系统外观，也可固定为浅色或深色。

在 `views/` 下的组件中定义自己的词表。每项依次填写简体中文和英文。在模板或 `computed` 中调用翻译函数，语言切换时会立即更新。

```vue
<script setup lang="ts">
import { defineMessages } from '../composables/usePreferences'

const page = defineMessages({
  title: ['采集记录', 'Recordings'],
  empty: ['暂无记录', 'No recordings yet'],
})
</script>

<template>
  <section class="card">
    <h2>{{ page('title') }}</h2>
    <p>{{ page('empty') }}</p>
  </section>
</template>
```

使用 [main.css](../src/renderer/src/styles/main.css) 的 `var(--panel)`、`var(--text)`、`var(--accent)` 等颜色变量让组件适配主题。偏好按 `package.json` 的 `name` 写入同源 `localStorage`，其他窗口通过 `storage` 事件同步。存储禁用时设置只影响当前窗口。

## 监听实时消息

[useBackendEvents.ts](../src/renderer/src/composables/useBackendEvents.ts) 提供三种订阅方式。组件卸载后会自动取消订阅。

- `useBackendEvent(listener)` 逐条处理收到的 JSON 事件，适合任务进度更新。
- `useBackendEvents()` 返回供页面展示的最近 12 条记录。列表按绘制帧刷新，收到 `system.connected` 时清空旧记录。
- `useBinaryFrame(listener)` 接收原始字节，业务组件按自己的协议解码。例如，在组件的 `<script setup lang="ts">` 中记录最新帧大小。

```ts
import { shallowRef } from 'vue'
import { useBinaryFrame } from '../composables/useBackendEvents'

const latest = shallowRef({ bytes: 0, skipped: 0 })
useBinaryFrame((frame, skipped) => {
  latest.value = { bytes: frame.byteLength, skipped }
})
```

当渲染器来不及处理时，主进程只保留最新的待发送帧。`skipped` 只统计本次发送前主进程合并的帧数。需要完整记录时，在 Python 端保存原始数据，页面只做预览。

## 新增桌面窗口

在 [主进程入口](../src/main/index.ts) 的 `windows` 中注册窗口 ID、尺寸和最少需要的权限。在 `App.vue` 中按窗口的 URL 片段选择视图，再从主窗口调用 `window.desktop.system.openWindow(id)`。主进程按注册信息校验授权。默认设置窗口使用 `#settings`，可以查看状态和诊断、按权限打开日志，但不能发业务请求或接收实时帧。

验证时，打开设置切换主题和语言，检查主窗口是否同步。关闭应用再启动，确认偏好保留。运行 `node --test scripts/tests/renderer.test.mjs` 可检查状态更新、订阅清理、偏好和权限判断。
