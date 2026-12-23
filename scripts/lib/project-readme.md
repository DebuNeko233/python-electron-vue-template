# {{name}}

使用 Windows x64、Node.js 22.12+ 和 pnpm。在项目根目录执行以下命令。首次运行需联网准备 Electron、uv 和 Python 环境。

```powershell
pnpm install
pnpm dev
```

窗口显示 **Python ready** 后即可开始开发。若显示四个示例页面，先阅读[如何移除示例](docs/remove-demo.md)。精简版可直接编辑 [HomeView.vue](src/renderer/src/views/HomeView.vue)。

| 我要做什么 | 从这里开始 |
| --- | --- |
| 修改应用名、窗口和版本 | `pnpm configure`，用 `pnpm project:info` 复查 |
| 加一个 Python 接口 | [路由](backend/src/{{backend}}/api/routes.py) · [从接口到页面](docs/extend-features.md) |
| 检查改动 | `pnpm check` 执行类型检查、Node 和 Python 测试 |
| 交付 Windows 应用 | [打包要求和验收](docs/portable-build.md)，将 `dist/win-unpacked/` 整个目录交给用户 |

[文档目录](docs/README.md) · [排错](docs/troubleshooting.md) · [后端](backend/README.md)
