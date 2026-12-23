# 开发文档

第一次上手先完成[启动与验证](getting-started.md)。HTTP 就绪且 WebSocket 在线后，可直接从下面选一项。

## 开始做自己的应用

| 当前目标 | 阅读顺序 |
| --- | --- |
| 创建项目，或修改应用 ID、版本、窗口 | [创建与配置](customization.md) |
| 去掉示例并保留通信和打包 | [何时移除、怎样恢复](remove-demo.md) |
| 写通一个真实的前后端功能 | [文本统计教程](extend-features.md) |
| 单独调试一个进程 | [分开启动](manual-start.md) |

## 理解代码

- [三个独立模块](modules.md)说明业务边界、可选服务和运行时升级。
- [界面与偏好](renderer.md)说明登录、语言、主题和设置窗口。

- [目录与改动范围](project-structure.md)列出入口、责任和配套测试。
- [运行架构](architecture.md)解释由谁启动后端，断线与退出时如何处理。
- [通信契约](communication.md)列出 IPC 白名单、HTTP 约束、事件顺序和鉴权。
- [Python 后端](../backend/README.md)说明路由、业务服务与应用生命周期。

## 维护与发布

- [依赖版本](dependencies.md)和 [uv 引导](uv-bootstrap.md)说明开发机与发行包的区别。
- [日志目录及规范](logging.md)和[故障排查](troubleshooting.md)按症状定位问题。
- [三平台构建与验收](portable-build.md)涵盖普通测试包、增量编译和完整重编。

文档按用途拆分。创建流程参考 [electron-vite](https://electron-vite.org/guide/)，示例清理步骤参考 [Expo](https://docs.expo.dev/tutorial/create-your-first-app/)，开发与发布指南的划分参考 [FastAPI Full Stack Template](https://github.com/fastapi/full-stack-fastapi-template)。操作命令以本项目为准。
