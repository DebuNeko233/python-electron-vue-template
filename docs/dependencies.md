# 管理依赖和 Python 版本

开发和打包读取同一份依赖声明。先判断发布后是否需要这个包，再决定把它放在哪里。

| 用途 | 声明位置 | 例子 |
| --- | --- | --- |
| 应用运行时的 JavaScript 库 | `package.json` 的 `dependencies` | Vue、ws |
| 前端编译、类型检查和打包工具 | `package.json` 的 `devDependencies` | Vite、TypeScript、electron-builder |
| 发行版的 Python 依赖 | `backend/pyproject.toml` 的 `[project].dependencies` | FastAPI、Loguru |
| Python 测试和编译工具 | 同一文件的 `[dependency-groups].dev` | pytest、httpx2、Nuitka |
| 开发与打包使用的 Python 版本 | `backend/.python-version` | `3.12` |

桌面运行时在 `package.json` 中声明，由 `pnpm-workspace.yaml` 的 `link:packages/electron-python-runtime` 覆盖到本地源码，随 Main 和 Preload 构建。后端通过 `[tool.uv.sources]` 引入本地可编辑依赖 `python-desktop-runtime`。应用自己的依赖写在根目录或 `backend/` 的声明文件，两个运行时使用[框架升级命令](customization.md)同步。

加固包对 Main 进程的外部模块有额外限制。添加需要随包分发的 Node 依赖或 Python 原生库时，查看[打包与资源检查](portable-build.md)。

## 安装或更新

在项目根目录执行 `pnpm install` 和 `pnpm run setup` 可同步两端开发环境。后者会调用 uv，**保留命令中的 `run`**，避免调用 pnpm 自身的安装命令。

下表的 `NAME` 请替换成实际包名，按需要选一条执行。

| 操作 | JavaScript | Python |
| --- | --- | --- |
| 添加运行依赖 | `pnpm add -w NAME` | `uv add --project backend NAME` |
| 添加开发依赖 | `pnpm add -Dw NAME` | `uv add --project backend --dev NAME` |
| 在现有范围内更新指定包 | `pnpm update NAME` | `uv lock --project backend --upgrade-package NAME` 后执行 `pnpm run setup` |

只有项目本地 uv 时，可直接编辑 `backend/pyproject.toml`，再运行 `pnpm run setup`。需要使用 uv 子命令时，将表中的 `uv` 替换为[实际可执行文件路径](uv-bootstrap.md)。

## 更换解释器

先关闭开发后端和占用虚拟环境的调试器。下例切换到 Python 3.11。

```powershell
pnpm python:list
pnpm python:use 3.11
pnpm python:info
```

`python:use` 会**删除并重建 `backend/.venv`**，写入新的版本声明，下次打包也使用该版本。请将代码、模型和用户数据保存在虚拟环境之外。若通过 `pnpm configure` 只改了版本声明，运行 `pnpm run setup` 同步后再检查实际版本。

## 升级后验证

在项目根目录运行 `pnpm check`，它会依次执行类型检查、脚本测试和后端测试。遇到失败时，可以单独运行对应的 `pnpm typecheck`、`pnpm test:scripts` 或 `pnpm test:backend`。

如果继续支持 Python 3.10，还要验证最低版本。模板为 3.10 选择 httpx2 2.14 系列，为 3.11 及以上选择 2.18 系列。下面的测试使用临时环境，不会替换开发用的 `.venv`。

```powershell
uv run --isolated --project backend --python 3.10 --group dev pytest -q backend/tests packages/python-desktop-runtime/tests
```

发布前在目标平台运行 `pnpm build`。构建脚本用 `uv export --no-dev` 导出生产依赖，并检查发行运行时中没有 Nuitka。

## 为什么不同机器可能解析到不同版本

`pnpm-workspace.yaml` 通过 `lockfile: false` 禁用 pnpm 锁文件。uv 可以维护本地 `backend/uv.lock`，Git 会忽略它。只更新本地 uv 锁文件不会改变其他机器的安装结果。需要依赖某个修复时，在依赖声明中提高最低版本，并提交声明和相关代码。

同一提交在不同日期安装时可能得到不同的兼容版本。发布时建议保存通过验收的完整目录和实际依赖版本。业务项目如需可复现构建，应统一调整锁文件、忽略规则和 CI 安装参数。
