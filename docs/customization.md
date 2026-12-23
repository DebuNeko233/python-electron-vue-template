# 创建与配置项目

## 用参数创建

以下命令从原始模板根目录执行，无需先安装模板依赖。目标必须是新目录或空目录。命令不会复制 Git 历史、本地环境、依赖目录或历史构建产物。

```powershell
node scripts/project.mjs create ../orbit-desk --preset minimal --product "星河工具" --app-id cn.orbit.desk --backend orbit_service_backend --yes
```

交互创建时，输入 `node scripts/project.mjs create`，按回车采用建议值。默认只询问目录、类型、项目名和显示名。需要指定 Python 模块等参数时，在高级设置处输入 `y`。确认步骤输入 `n` 可以取消。

| 仅创建时指定 | 取值 |
| --- | --- |
| `--preset` | `minimal` 为默认精简首页。`demo` 附带 HTTP、任务、IPC 示例和[清理工具](remove-demo.md) |
| `--name` | 从目录名推导。最多 64 个字符，以小写英文字母开头，可含数字和短横线。用作 npm 包名和开发数据目录标识 |
| `--backend` | 默认由项目名生成，例如 `orbit_desk_backend`。小写英文字母开头，使用小写字母、数字和下划线，以 `_backend` 结尾。与 Python 导入、包目录、原生模块关联 |

`--yes` 跳过所有提问，适合自动化。非交互环境自动采用默认值或原有配置。`--dry-run` 只预览，优先于 `--yes`。例如检查示例项目会使用哪些参数，可执行 `node scripts/project.mjs create ../playground --preset demo --dry-run`。

## 调整已有项目

在生成项目的根目录执行。改动前先停止应用，之后重新启动。已打好的发行包需要重新构建。

```powershell
pnpm project:info
pnpm configure --product "星河工具 Pro" --version 1.2.0 --width 1280 --height 800 --dry-run
pnpm configure --product "星河工具 Pro" --version 1.2.0 --width 1280 --height 800 --yes
```

不加参数的 `pnpm configure` 会逐项询问。也可以从外部使用 `node scripts/project.mjs show ../orbit-desk` 或 `node scripts/project.mjs configure ../orbit-desk`。配置命令适用于使用本版配置结构的项目。

| 创建和配置均可用 | 影响范围 |
| --- | --- |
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
