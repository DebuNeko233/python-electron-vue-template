# 打包并交付 Windows x64 应用

确认应用能在开发环境启动。在 Windows x64 构建机上安装 Node.js 22.12+、pnpm 和 Visual Studio Build Tools，选择“使用 C++ 的桌面开发”工作负载及 Windows SDK。只做普通测试包时可以跳过 C++ 工具链。

## 选择构建命令

先关闭正在运行的旧版应用。在项目根目录运行 `pnpm install`，然后选择一个命令。

| 目标 | 命令 | 输出目录 |
| --- | --- | --- |
| 日常发布，优先复用通过验证的原生扩展 | `pnpm build` | `dist/win-unpacked/` |
| 忽略缓存，强制重新编译 Python 应用包 | `pnpm build:full` | `dist/win-unpacked/` |
| 快速排查环境或打包问题，保留 Python 应用源码 | `pnpm build:plain` | `dist/plain/win-unpacked/` |

只有前两种命令会执行 Nuitka 编译或缓存复用、Electron 入口混淆和成品审计。**普通包仅供测试**。两类输出互相独立，共用构建中间目录，同一工作目录不能同时构建或清理。

## 验收与交付

1. 确认命令成功退出，终端显示本次构建的输出目录。若构建失败，磁盘上可能仍有上一次的产物。
2. 复制或压缩**整个 `dist/win-unpacked/` 目录**。在另一台 Windows x64 电脑解压，双击以应用显示名命名的 EXE。目标电脑无需安装 Node.js、Python 或 uv。
3. 确认窗口可用、Python 状态变为 `ready`，再执行一项实际业务操作。关闭窗口，确认应用启动的后端随之退出。使用硬件、厂商 DLL 或模型的项目，还需验证对应设备与资源。
4. 保留已验收的发布目录。运行 `pnpm clean` 会删除当前项目的 `build/`、`out/` 和 `dist/`，包括两类产物和原生编译缓存。它会保留开发环境、uv 缓存和用户数据。

## 单独复查成品

下面的命令在构建机的项目根目录执行。第一条检查实际加载的解释器、DLL 与模块位置。第二条验证后端握手、鉴权、HTTP、WebSocket、日志和停机。第三条启动真实 Electron，验证 Vue 挂载、Preload 通信及日志写入。最后一条会强制结束**测试启动的 Electron 进程**，检查 Python 能否独立退出。

```powershell
node scripts/verify-runtime.mjs dist/win-unpacked/resources/backend
node scripts/smoke/backend.mjs
node scripts/smoke/electron.mjs
node scripts/smoke/parent-exit.mjs
```

加固构建已自动执行前三项。[Windows CI](../.github/workflows/quality.yml) 另外执行父进程退出测试，检查普通包与加固包互不覆盖，并比较增量构建命中的原生扩展。CI 只上传加固版。

普通包可用以下两条命令补做进程测试。显式传入路径可以避免误测之前的加固版。

```powershell
node scripts/smoke/backend.mjs dist/plain/win-unpacked/resources/backend
node scripts/smoke/electron.mjs dist/plain/win-unpacked
```

## 构建过程与缓存

[构建脚本](../scripts/build.mjs)根据 `backend/.python-version` 查找 uv 管理的标准 CPython，绕过已激活的虚拟环境。缺少指定版本时才安装。脚本按解释器实际的 `sys.base_prefix` 和 DLL 路径复制运行时，再将生产依赖和应用包安装到副本。发行目录的 `resources/backend/manifest.json` 记录解释器、版本、DLL 和包名。

Nuitka 属于[开发依赖](dependencies.md)。构建优先复用兼容的开发环境，必要时用发行解释器在临时目录同步编译工具。两类发行包都排除 Nuitka。

| 在构建日志中看到 | 含义 |
| --- | --- |
| `Reusing local Python` | 已找到解释器。缺失的依赖仍可能需要下载 |
| `Native cache hit` | 已核对扩展及编译报告，跳过重复的 Nuitka 编译。仍会组装运行时、构建前端并执行验收 |
| `Native cache miss` | 首次编译、输入变化或缓存无效。后端源码、生产依赖、解释器、编译配置及相关脚本均参与判断 |

仅在最终包通过验证后才更新 `build/native-cache/`。只在可信的本地工作目录复用它。单独修改前端通常可以命中缓存。

## 增加业务资源时检查什么

- **Python 包**会编译成 `sample_backend*.pyd`，另保留两个固定启动文件供 `python -IB -m sample_backend` 使用。包内的 `_entry.py` 由构建保留。新增资源需安排复制并在[应用包检查](../scripts/lib/compile-backend.py)中明确允许。构建还会核对模块覆盖和编译前后的 OpenAPI 定义。
- **Electron 主进程**增加外部依赖时，同步核对[打包清单](../scripts/hardened.yml)和[归档审计](../scripts/lib/release-audit.mjs)。加固版会检查 EXE 的五项 fuse 设置、ASAR 完整性和入口文件。
- **业务数据和日志**写入用户数据目录，避免随发行目录替换而丢失。编译和混淆不能替代代码签名、权限控制和密钥管理，第三方 Python 库仍可能包含源码。

遇到 DLL、目录占用、打包工具或启动问题，按[故障排查](troubleshooting.md)定位。
