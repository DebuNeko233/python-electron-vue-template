# 我要改哪份代码

以下路径相对于项目根目录。生成项目时，Python 模块名会同步替换成创建时的选择。

| 我要改 | 从这里开始 | 配套检查 |
| --- | --- | --- |
| 精简首页、全局样式 | [HomeView.vue](../src/renderer/src/views/HomeView.vue) · [main.css](../src/renderer/src/styles/main.css) | `pnpm dev` 调整窗口尺寸和状态 |
| 页面装配与重试 | [App.vue](../src/renderer/src/App.vue) · [连接状态](../src/renderer/src/composables/useBackendConnection.ts) | [渲染层测试](../scripts/tests/renderer.test.mjs) |
| 示例导航和任务界面 | 仅示例版的 `src/renderer/src/demo/` | [示例清理](remove-demo.md) |
| 新增业务功能 | `src/renderer/src/services/`、[Python 路由](../backend/src/sample_backend/api/routes.py)、`backend/src/sample_backend/services/` | [功能教程](extend-features.md) |
| 管理实时通知 | [Python 事件中心](../backend/src/sample_backend/services/event_hub.py) · [Main 连接](../src/main/event-stream.ts) · [Vue 订阅](../src/renderer/src/composables/useBackendEvents.ts) | [事件测试](../backend/tests/test_event_hub.py) |
| 增加文件或窗口操作 | [共享类型](../src/shared/bridge.ts) · [Preload](../src/preload/index.ts) · [Main](../src/main/index.ts) · [桌面服务](../src/renderer/src/services/desktop.ts) | [访问限制](communication.md)和真实打包窗口 |
| 后端启动、重试和退出 | [BackendManager](../src/main/backend-manager.ts) · [Python 入口](../backend/src/sample_backend/__main__.py) | [进程测试](../scripts/tests/backend-manager.test.mjs)和父进程退出测试 |
| 名称、版本、窗口 | [配置命令](customization.md) · [应用配置](../src/shared/app-config.json) | `pnpm project:info` |
| 开发启动和运行环境 | [开发启动器](../scripts/dev.mjs) · [Python 命令](../scripts/python.mjs) · [uv 引导](uv-bootstrap.md) | 分终端和单终端都启动一次 |
| 安装依赖、打包额外资源 | [依赖规则](dependencies.md) · [构建入口](../scripts/build.mjs) · [打包配置](../electron-builder.yml) | [成品检查](portable-build.md) |

## 什么时候拆文件

- 第一条业务路由可直接放进 `api/routes.py`。同一业务有多个端点时，按领域新建路由，再由 `main.py` 注册。
- 把计算和存储逻辑放入服务模块，让路由负责参数校验、调用和错误映射。需要关闭的后台资源跟随应用或路由的生命周期。
- Vue 组件负责输入和展示。请求函数放在 `services/`，跨组件的订阅和状态逻辑放在 `composables/`。不要为每个页面重复连接 WebSocket。
- 工具入口放 `scripts/`，可复用的辅助函数放 `scripts/lib/`。`scripts/tests/` 验证可隔离的行为，`scripts/smoke/` 检查真实成品。
