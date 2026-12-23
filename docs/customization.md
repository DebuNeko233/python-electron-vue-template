# 创建与配置桌面应用

## 从模板创建项目

在原始模板根目录执行 `node scripts/project.mjs create ../my-app`。终端会逐项询问，回车采用方括号内的值，在确认时输入 `n` 可取消。若要在自动化环境中跳过提问，可直接指定参数。

```powershell
node scripts/project.mjs create ../my-app --product "星河工具" --app-id cn.example.tools --python 3.12 --width 1280 --height 800 --yes
cd ../my-app
pnpm install
pnpm dev
```

目标必须是新目录或空目录。脚手架只生成模板清单内的源码、脚本、测试、文档和 CI 配置，跳过 Git 历史、个人环境文件、依赖和构建产物。新项目保留配置工具。再次创建其他项目时，请从原始模板运行创建命令。

## 查看与修改配置

在已生成的项目根目录运行以下命令。请先关闭正在运行的应用，再修改配置并重新启动。修改发行包需要重新构建。

```powershell
pnpm project:info
pnpm configure --product "星河工具 Pro" --version 1.2.0 --dry-run
pnpm configure --product "星河工具 Pro" --version 1.2.0 --yes
```

不带参数的 `pnpm configure` 打开交互向导。创建和配置均支持 `--dry-run` 预览、`--yes` 跳过提问。非交互环境沿用默认值或项目现有值。

| 参数 | 含义 |
| --- | --- |
| `--name` | 仅创建时指定。默认从目录名推导，使用小写字母、数字和短横线，以字母开头 |
| `--backend` | 仅创建时指定。默认由项目名生成，例如 `my_app_backend`。使用小写 Python 标识符，以 `_backend` 结尾 |
| `--product` | 中文或英文显示名，用于窗口标题、侧栏和 Windows EXE 文件名，无需扩展名 |
| `--app-id` | 应用 ID，发行前请设置为自己的反向域名，例如 `cn.example.tools` |
| `--version` | 桌面应用版本，如 `1.2.0`。Python 包和 API 版本独立维护 |
| `--python` | 解释器版本，例如 `3.12` 或 `3.12.9`。更改声明后关闭后端并运行 `pnpm setup` 同步环境 |
| `--width`、`--height` | 初始宽度 800–8192，初始高度 600–8192，单位为像素 |

创建时自动同步 Python 源码目录、发行包名、导入、启动参数、Nuitka 编译、测试和 CI。配置时只按需更新 `package.json`、`electron-builder.yml`、`src/shared/app-config.json` 和 `backend/.python-version`，保留业务代码。

更改显示名会改变 EXE 文件名，也可能改变 Electron 用户数据目录。已有数据不会自动迁移。不要把持久业务数据放在 `dist/win-unpacked` 中。

## 加 Python 依赖

编辑 `backend/pyproject.toml` 的 `dependencies`，然后在根目录运行：

~~~powershell
uv lock --project backend --upgrade
uv sync --project backend
pnpm test:backend
pnpm build
~~~

只需要提交 `backend/pyproject.toml`；本地自动生成的 `backend/uv.lock` 被 Git 忽略。
不要复制开发 `.venv`。`pnpm build` 根据兼容版本范围装配正式依赖并构建独立 CPython 运行时。
详细策略见 [依赖管理](dependencies.md)。

如果包包含原生 DLL、GPU、OpenCV/PyTorch 或硬件 SDK，
还需检查资源装配、第三方许可证以及无开发环境 Windows 电脑的实际运行情况。

## 修改 Python 版本

建议通过 `pnpm python:use 3.11` 切换；它会删除整个旧 `backend/.venv`
并重建，不影响 uv 的用户级解释器缓存。
当前版本声明 `backend/pyproject.toml` 中的 `requires-python`
只是兼容范围，不表示所有第三方依赖都支持其中每个 Python 版本。

## 加业务资源、配置、模型文件

- 源码中的业务资源可放在业务目录，使用相对模块位置获取资源。
- 发行资源若不属于 Python Package，请明确在 `electron-builder.yml`
  或 `scripts/build.mjs` 中组装，再提供统一路径获取方法。
- 数据库、日志、运行时配置、用户选择的模型输出不应写入只读安装资源目录。
  正式环境数据根目录由 `APP_DATA_DIR` 指向 Electron 用户数据目录。
- 不要硬编码 `C:\Users\某用户` 或依赖当前工作目录。

## 何时引入新框架？

- 少量页面：继续使用 `navigation.ts` 的当前选项卡导航；
  确有 URL、嵌套路由、历史导航时才考虑 vue-router。
- 少量 Vue 状态：使用 `composables/`；
  多页面复杂状态共享时再考虑 Pinia。
- 需要持久化：先明确数据模型、迁移、备份与路径，再引入数据库。
- 相机与硬件：业务模块负责生命周期、安全停机；不要让 Electron
  的超时强杀成为实际设备的唯一保护机制。

## 发布验收顺序

1. `pnpm test:backend` 和 `pnpm typecheck`。
2. Windows `pnpm build`。
3. Python HTTP / WebSocket / 任务 / Electron IPC 全部实际工作。
4. 正常退出和强制结束 Electron 后 Python 没有残留。
5. 复制**整个** `dist/win-unpacked` 到另一目录运行。
6. 正式发布前优先在没有安装 Python/Node 的离线 Windows 电脑做手工验收。

CI 能验证模板当前依赖的烟雾路径，但不保证任意新 SDK、硬件或模型都能工作。
