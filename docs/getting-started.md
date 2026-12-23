# 第一次启动

完成后，应能在桌面窗口看到“HTTP 就绪”和“WebSocket 在线”，并让一次界面改动生效。首次准备依赖需要联网。仅开发无需安装 MSVC、Windows SDK 或系统 Python。

## 1. 确认环境

在 Windows x64 的 PowerShell 中运行 `node -v` 和 `pnpm -v`。Node.js 至少为 22.12。如果还没有 pnpm，可按 [pnpm 官方安装说明](https://pnpm.io/installation)安装。

## 2. 选择起点

**已经有生成好的项目**就直接进入其根目录，跳到第 3 步。下面两条命令只在原始模板根目录执行，二选一。

```powershell
# 正式开发。得到一个可替换的首页
node scripts/project.mjs create ../my-app --preset minimal --yes

# 学习通信。包含示例页面、Python 示例路由和对应测试
node scripts/project.mjs create ../playground --preset demo --yes
```

省略 `--yes` 可交互设置项目名、中文显示名和高级参数。复制创建完成后打印的切换目录命令。不要在模板目录里安装新项目的依赖。

## 3. 安装和启动

```powershell
pnpm install
pnpm dev
```

Windows 默认打开两个终端，分别运行 FastAPI 和 Electron。macOS 和 Linux 默认共用一个终端。首次启动会准备 Python 环境并检查 Electron 文件。若窗口先打开，等待后端完成初始化。仍未连接时，[分开启动](manual-start.md)定位出错的一端。

| 预设 | 如何确认跑通 |
| --- | --- |
| 精简版 | 看见应用名、Python 独立进程、HTTP 就绪和 WebSocket 在线。在 `src/renderer/src/views/HomeView.vue` 的 `<slot />` 下添加 `<p>我的工作区</p>` 并保存，窗口显示新内容 |
| 示例版 | 在 HTTP 示例发送一段文字并检查回显。启动任务，切到其他页再回来观察进度，尝试取消。打开文件选择器再取消，确认窗口正常 |

两种预设都能打开设置窗口。切换语言和主题，确认主窗口同步更新。默认无需登录。启用账号后，登录完成才连接 WebSocket，详见[登录和权限](communication.md)。

## 4. 结束体验，转入开发

- 精简版可以直接[新增一个 Python 接口并在页面中使用](extend-features.md)。
- 示例版在**写入业务代码前**完成[示例清理](remove-demo.md)最省事。需要一直保留参考时，让示例项目独立存在，再创建一个精简版。
- 关闭桌面窗口后，在独立的开发终端按 `Ctrl+C` 停止服务。切换项目时确认旧进程已释放 `8765` 端口。

## 5. 检查改动

`pnpm check` 按顺序运行 Vue/TypeScript 类型检查、Node 测试和 Python 后端测试，任一步出错即停止。它不会打开窗口或生成 EXE。交付前另做 [目标平台构建和成品验证](portable-build.md)。
