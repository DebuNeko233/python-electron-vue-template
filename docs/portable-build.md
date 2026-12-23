# Windows x64 打包与验证

| 命令 | 产物 | 使用场景 |
| --- | --- | --- |
| `pnpm build` | `dist/win-unpacked/` | 默认加固版，首次编译后端，后续自动复用已验证的原生扩展 |
| `pnpm build:full` | `dist/win-unpacked/` | 加固版，忽略原生缓存并强制重新编译后端 |
| `pnpm build:plain` | `dist/plain/win-unpacked/` | 普通测试包，保留应用源码，跳过 Nuitka 和 Electron 加固，无需 MSVC |
| `pnpm clean` | 删除仓库内的 `build/`、`out/` 和 `dist/` | 同时清除原生缓存，保留开发虚拟环境、uv 缓存和用户数据 |

两种目录都要整体复制，运行其中的 `SampleApp.exe`。构建前先关闭正在运行的对应版本。构建和清理共享 Windows 命名管道锁，同一工作目录一次只能运行其中一个命令。

## Python 运行时

构建脚本按 `backend/.python-version` 查找 uv 管理的标准 CPython，排除已激活的虚拟环境，缓存缺失时才安装。脚本读取解释器的 `sys.base_prefix` 和 Windows 实际加载的 DLL 路径，直接在 `build/backend/runtime` 中组装副本，避免 Windows 锁定 DLL 后重命名整个目录。生产依赖只安装到副本。

清理完成后生成 `manifest.json`，记录解释器路径、请求版本、实际 DLL 相对路径和后端包名。打包前后均在受限 PATH 下检查实际加载的 DLL、标准库、原生依赖和 FastAPI 路由。可单独复查交付目录。

~~~powershell
node scripts/verify-runtime.mjs dist/win-unpacked/resources/backend
node scripts/smoke/backend.mjs
node scripts/smoke/electron.mjs
node scripts/smoke/parent-exit.mjs
~~~

如果报告 DLL 缺失或版本不符，先检查 `uv python find --system --managed-python --no-project --no-python-downloads 3.12` 的输出，按项目配置替换版本号。不要从其他 Python 安装目录单独拷贝 DLL。若提示 `EPERM`，先关闭占用目标目录的程序，再重新构建。

## 默认加固与增量编译

在 Windows x64 上安装 Visual Studio Build Tools 的“使用 C++ 的桌面开发”工作负载及 Windows SDK。Nuitka 由 `backend/pyproject.toml` 的 `dev` 依赖组管理。`uv sync --project backend` 会安装编译器，加固构建也会自动同步该组。编译时优先使用 `backend/.venv`，仅在开发解释器与发行解释器的原生扩展 ABI 不匹配时，才用目标解释器在临时目录同步同一组依赖。两种发行包均排除 Nuitka。建议先用模板默认的 Python 3.12 验证。

- 以已安装的应用包为输入，与仓库源码逐文件比对，编译为 `sample_backend*.pyd`。保留两个固定的 Python 启动文件以支持 `python -IB -m sample_backend`。检查编译报告的模块覆盖及编译前后 FastAPI 的 OpenAPI 定义。
- Electron 将 Main 和 Preload 构建为 CJS 并混淆入口。打包后读取 EXE 的五项 fuse 设置与 ASAR 完整性记录，核对归档文件、分块哈希及两个入口。再运行打包后端和 Electron 冒烟测试。
- 以上验证全部通过后更新 `build/native-cache`。仅改前端可复用原生扩展，仍会重新组装运行时、构建前端并执行验收。后端源码、生产依赖、解释器、构建脚本或编译配置变化时重编。缓存损坏或缺少报告时自动重编。缓存仅供本地可信工作目录使用。
- 编译与混淆降低直接读取源码的便利性，不能代替签名、密钥管理或访问控制。第三方 Python 依赖仍可包含源码。

定制时，应用包的 `_entry.py` 由构建保留。新增非 Python 资源时更新 `scripts/lib/compile-backend.py` 的文件清单。更换示例路由或服务时同步更新 `scripts/lib/check-backend.py`、`scripts/verify-runtime.mjs` 及冒烟测试。引入额外的 Main 外部依赖时同步调整 `scripts/hardened.yml` 和 `scripts/lib/release-audit.mjs` 的归档白名单。

跨平台可用 `uv run --project backend python -IB -m unittest discover -s scripts/tests` 验证编译缓存和模块检查。[quality 工作流](../.github/workflows/quality.yml) 在 Windows 上依次执行 `build:full`、`build:plain` 和 `build`，核对两种输出目录、进程启动和缓存命中。仅上传最后生成的加固版。
