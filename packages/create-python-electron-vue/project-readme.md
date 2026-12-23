# {{name}}

在 Windows x64、macOS 或 Linux 准备 Node.js 22.12+ 和 pnpm。在项目根目录执行以下命令。首次运行需联网准备 Electron、uv 和 Python 环境。

```powershell
pnpm install
{{setup}}
pnpm dev
```

上面的命令对应创建时的选项。修改过配置后，用 `pnpm project:info` 查看当前功能。仅在启用账号且尚未开户时需要[创建本地账号](backend/README.md)。将 `developer` 换成你的用户名，按提示输入 12–256 个字符的密码。账号模式下，登录后 WebSocket 才会连接。

窗口显示 HTTP 已就绪且 WebSocket 在线后即可开始开发。若显示四个示例页面，先阅读[如何移除示例](docs/remove-demo.md)。精简版可直接编辑 [HomeView.vue](src/renderer/src/views/HomeView.vue)。

| 我要做什么 | 从这里开始 |
| --- | --- |
| 修改功能、应用名、窗口和版本 | `pnpm configure` 选择要改的项，见[功能和账号配置](docs/customization.md) |
| 加一个 Python 接口 | [路由](backend/src/{{backend}}/api/routes.py) · [从接口到页面](docs/extend-features.md) |
| 检查改动 | `pnpm check` 执行类型检查、Node 和 Python 测试 |
| 配置服务、框架升级 | [模块与升级](docs/modules.md) · [主题和语言](docs/renderer.md) |
| 交付应用 | 在目标系统运行 `pnpm build:release`，见[打包要求和验收](docs/portable-build.md) |

[文档目录](docs/README.md) · [排错](docs/troubleshooting.md) · [后端](backend/README.md)
