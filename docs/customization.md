# 创建与配置项目

## 通过向导创建

在模板根目录运行 `node scripts/project.mjs create`。无需先安装模板依赖。已经知道目录名时，用 `node scripts/project.mjs create ../orbit-desk` 跳过目录输入。目标需为新目录或空目录。

1. 选择精简首页 `minimal` 或通信示例 `demo`，输入应用显示名。项目包名和 Python 模块名由目录名生成，可在确认页修改。使用中文目录名时，向导会尝试保留中文显示名并生成 `app-` 开头的英文包名。
2. 在功能列表中，用 **↑ ↓** 移动，按 **空格** 勾选或取消，按 **Enter** 确认。勾选账号会自动选择 SQLite。要同时关闭这两项，先取消账号，再取消 SQLite。
3. 写入前核对预设、名称、功能和版本等配置。需要修改时选择相应的项目。支持快捷键的终端可用 **Esc** 返回，用 **Ctrl+C** 取消。终端显示编号时按提示输入编号，输入 `/back` 返回。

创建完成后，切换到新目录，按[首次启动步骤](getting-started.md)安装依赖。Git 历史、本地开发环境和历史构建产物不会被复制。

## 功能怎么选

| 功能 | 命令行名称 | 启用后的变化 |
| --- | --- | --- |
| SQLite | `sqlite` | 后端启用本地数据库，可保存设置和业务数据。单独开启时无需登录 |
| 账号登录与权限 | `accounts` | 自动启用 SQLite。用户登录后才能进入工作区和接收事件。首次启动前需[创建本地账号](../backend/README.md) |
| 本地崩溃记录 | `crash-reports` | **默认开启**。只在本机保留 Electron 崩溃转储，不上传 |
| 安装包自动更新 | `updates` | 需要 HTTPS 发行目录。安装包会在用户确认后下载更新。Windows 和 macOS 需准备签名，见[更新与签名](portable-build.md) |

两种预设的功能选项相同。`backend/src/sample_backend/desktop_features.py` 中的 `STORAGE` 和 `ACCOUNTS` 控制后端。`src/shared/app-config.json` 的 `crashReports` 和 `updates` 控制桌面端。关闭 SQLite 或账号选项会保留原有数据。

## 用参数创建

创建一个带登录和崩溃记录的精简项目，再创建本地开发账号。将 `developer` 换成你的用户名。密码在终端输入，不要写进命令。

```powershell
node scripts/project.mjs create ../orbit-desk --preset minimal --product "星河工具" --app-id cn.orbit.desk --backend orbit_service_backend --features accounts,crash-reports --yes
cd ../orbit-desk
pnpm install
pnpm account:add developer --grant desktop.files --grant desktop.logs
pnpm dev
```

`--features` 用逗号分隔，指定**完整功能列表**，会替换原先的选择。`--features none` 关闭全部可选功能。创建时不指定列表默认只启用本地崩溃记录，修改配置时省略此参数会保留当前选择。

`--yes` 跳过向导，适用于自动化。`--dry-run` 只预览，不写文件，即使同时传入 `--yes` 也只预览。例如，运行 `node scripts/project.mjs create ../playground --preset demo --features sqlite --dry-run` 可在创建前核对选择。

| 仅创建时指定 | 取值 |
| --- | --- |
| `--preset` | `minimal` 为默认精简首页。`demo` 附带 HTTP、任务、IPC 示例和[清理工具](remove-demo.md) |
| `--name` | 从目录名推导。最多 64 个字符，以小写英文字母开头，可含数字和短横线。用作 npm 包名和开发数据目录标识 |
| `--backend` | 默认由项目名生成，例如 `orbit_desk_backend`。小写英文字母开头，使用小写字母、数字和下划线，以 `_backend` 结尾。与 Python 导入、包目录、原生模块关联 |

## 调整已有项目

先停止应用，在项目根目录执行 `pnpm configure`。选择要编辑的功能或参数，确认后用 `pnpm project:info` 复查配置，然后重启应用。已打好的发行包需要重新构建。

旧项目若没有 `desktop_features.py`，运行时升级不会自动添加功能开关。可新建一个同名、同模块名的项目作为对照，合并后端开关与应用入口、前端 `app-config.json` 和主进程入口，再同步 `scripts/project.mjs`、`scripts/lib` 中相关脚本、`scripts/python.mjs` 和 `package.json` 的 `account:add` 命令。保留自己的路由、插件和其他业务代码。

也可以用命令行预览名称、版本和窗口尺寸的改动，再执行更新。

```powershell
pnpm project:info
pnpm configure --product "星河工具 Pro" --version 1.2.0 --width 1280 --height 800 --dry-run
pnpm configure --product "星河工具 Pro" --version 1.2.0 --width 1280 --height 800 --yes
```

用下面的命令预览开启全部功能后的配置。请将示例地址换成你控制的 HTTPS 目录。向导仅保存配置，发布文件需要单独上传。

```powershell
pnpm configure --features sqlite,accounts,crash-reports,updates --update-url https://updates.example.com/desktop/ --dry-run
```

在模板根目录也可以运行 `node scripts/project.mjs show ../orbit-desk` 或 `node scripts/project.mjs configure ../orbit-desk`。

| 创建和配置均可用 | 影响范围 |
| --- | --- |
| `--features` | 用完整列表指定可选功能，或用 `none` 关闭所有选项 |
| `--update-url` | 自动更新的 HTTPS 发行目录。地址中不能包含用户名、密码、查询参数或片段 |
| `--product` | 窗口标题、示例侧栏和 EXE 名。支持中文和空格，省略扩展名。同步更新 `src/shared/app-config.json` 和 `electron-builder.yml` |
| `--app-id` | `electron-builder.yml` 中的反向域名标识。首次分发前替换 `com.example...`，后续版本保持稳定 |
| `--version` | `package.json` 中的桌面版本，格式为三个整数。后端包与 API 另行维护 |
| `--python` | `backend/.python-version`，例如 `3.12` 或 `3.12.9`。关闭后端后用 `pnpm run setup` 同步环境 |
| `--width`、`--height` | 应用初始窗口宽度 800–8192，高度 600–8192，写入 `src/shared/app-config.json` |

修改显示名可能改变 Electron 用户数据目录。配置工具不迁移已有数据。更改前记录[原数据目录](logging.md)，上线前验证升级路径。切换 Python 或增加原生依赖请看[依赖管理](dependencies.md)。

## 更新已有项目的两个运行时

使用含 `framework.json` 的生成项目。先保存业务改动并关闭项目进程，在**新版模板仓库**根目录执行第一条命令预览版本与文件清单。确认后运行第二条命令。

```powershell
node scripts/project.mjs upgrade ../orbit-desk
node scripts/project.mjs upgrade ../orbit-desk --yes
```

默认同时更新两个包。若只需更新一个包，在预览与执行命令中都加上 `--module python` 或 `--module electron`。脚手架按 `framework.json` 核对所选包的文件摘要，检查同一主次版本内的兼容更新。若运行时有本地修改、清单缺失、需要降级或跨版本迁移，先手动对比并合并。不要改写摘要绕过检查。

更新只替换 `packages/` 下所选的运行时和清单。原文件备份在项目同级的 `项目名-runtimes-随机后缀` 目录。业务代码和项目脚本保持原样。回到生成项目运行 `pnpm install`、`pnpm run setup` 和 `pnpm check`，重新验证桌面启动与打包。
