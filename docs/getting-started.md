# 第一次启动

完成后，应能在桌面窗口看到“HTTP 就绪”和“WebSocket 在线”，并让一次界面改动生效。首次准备依赖需要联网。仅开发无需安装 MSVC、Windows SDK 或系统 Python。

## 1. 确认环境

在终端中运行 `node -v` 和 `pnpm -v`。Node.js 至少为 22.12。如果还没有 pnpm，可按 [pnpm 官方安装说明](https://pnpm.io/installation)安装。

## 2. 选择起点

**已经有生成好的项目**就直接进入其根目录，跳到第 3 步。在模板仓库中，运行下面的命令启动向导。

```powershell
node scripts/project.mjs create ../my-app
```

选择 `minimal` 直接开发，选择 `demo` 体验通信示例。两种预设都支持中文显示名。用方向键移动，空格勾选功能，按 Enter 确认。勾选“账号登录与权限”会自动启用 SQLite。可以先保留默认值，以后用 `pnpm configure` 修改[功能选项](customization.md)。

确认创建后执行向导打印的切换目录命令。上面的例子对应 `cd ../my-app`。

## 3. 安装和启动

先在新项目根目录运行 `pnpm install`。**未启用账号或已有账号时，直接运行 `pnpm dev`。**

**启用账号且尚未开户时**，先创建本地开发账号，再启动。将 `developer` 换成你的用户名。下面的示例授权该用户选择文件和打开日志，方便完整体验示例。只需基本登录时可以省略两项 `--grant`。

```powershell
pnpm account:add developer --grant desktop.files --grant desktop.logs
pnpm dev
```

密码需输入两次，长度为 12–256 个字符。项目没有预置账号。开发账号不会随安装包分发，发行时请看[目标环境开户](../backend/README.md)。

Windows 默认打开两个终端，分别运行 FastAPI 和 Electron。macOS 和 Linux 默认共用一个终端。首次启动会准备 Python 环境并检查 Electron 文件。若窗口先打开，等待后端完成初始化。启用账号时先登录，WebSocket 才会连接。仍未连接时，[分开启动](manual-start.md)定位出错的一端。

| 预设 | 如何确认跑通 |
| --- | --- |
| 精简版 | 看见应用名、Python 独立进程、HTTP 就绪和 WebSocket 在线。在 `src/renderer/src/views/HomeView.vue` 的 `<slot />` 下添加 `<p>我的工作区</p>` 并保存，窗口显示新内容 |
| 示例版 | 在 HTTP 示例发送一段文字并检查回显。启动任务，切到其他页再回来观察进度，尝试取消。打开文件选择器再取消，确认窗口正常 |

两种预设都能打开设置窗口。切换语言和主题，确认主窗口同步更新。若登录后仍无法打开文件或日志目录，请核对[桌面权限](communication.md)。

## 4. 结束体验，转入开发

- 精简版可以直接[新增一个 Python 接口并在页面中使用](extend-features.md)。
- 示例版在**写入业务代码前**完成[示例清理](remove-demo.md)最省事。需要一直保留参考时，让示例项目独立存在，再创建一个精简版。
- 关闭桌面窗口后，在独立的开发终端按 `Ctrl+C` 停止服务。切换项目时确认旧进程已释放 `8765` 端口。

## 5. 检查改动

`pnpm check` 按顺序运行 Vue/TypeScript 类型检查、Node 测试和 Python 后端测试，任一步出错即停止。它不会打开窗口或生成 EXE。交付前另做 [目标平台构建和成品验证](portable-build.md)。
