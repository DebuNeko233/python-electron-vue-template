# 什么时候可以删除模板代码

**推荐时机是首次验证通信之后、开始写业务之前。** 精简版已跳过所有演示功能，直接修改 [HomeView.vue](../src/renderer/src/views/HomeView.vue) 即可。不要为了清理界面而删除整个 `src` 或 `backend`。

| 你的情况 | 应该怎么做 |
| --- | --- |
| 还没创建项目 | 用 `--preset minimal`，无需清理 |
| 只是把模板仓库克隆下来体验 | 在仓库里创建独立的精简项目。确认新项目能单独启动并保存了自己的改动后，原始模板目录可以删除 |
| 用 `--preset demo` 创建，已经跑通示例 | 停止开发和构建进程，按下面步骤预览、移出和验证 |
| 已在示例文件里开发，或业务代码引用了示例 | 先把业务代码、路由和测试移到独立文件，按手动清单逐项检查。不要直接删目录 |
| 已发布过应用 | 额外检查旧版本数据、外部调用和升级兼容性。删示例不会迁移数据 |

## 在新生成的示例项目中清理

先保存当前工作。以下两条命令分开执行，第一条不会写文件。

```powershell
pnpm demo:remove
```

检查清单中每个“移出”和“更新”文件。搜索自己的组件、服务和测试中是否还引用 `demo/`、`demo_router`、`demo_jobs`、`/api/echo` 或 `/api/tasks`。脚本能识别模板文件是否被修改，无法判断你新增代码中的业务依赖。

确认后执行以下命令。

```powershell
pnpm demo:remove --yes
pnpm check
pnpm dev
```

脚本将涉及的原文件移到**项目同级**的 `项目名-demo-随机后缀` 目录，输出实际路径。原有 `HomeView.vue` 和清单外文件保留。示例命令及其清单也一并移出，因此清理后不再有 `demo:remove` 命令。

如果提示文件已修改或缺失，先检查对应文件，按下表手动处理。不要通过修改校验值绕过检查。早期版本或直接克隆的仓库没有清理命令，请先核对实际文件布局。

## 手动清理清单

下表适用于本版生成的项目。先解除引用，再移走源文件。若项目已使用其中一部分功能，只移除不再使用的部分，并相应调整测试。

| 位置 | 可以移除或替换 | 应保留 |
| --- | --- | --- |
| `src/renderer/src/App.vue` | 将 `Workspace` 的导入从 `./demo/Workspace.vue` 改为 `./views/HomeView.vue`，再移出 `src/renderer/src/demo/` 中的示例文件 | `useBackendConnection`、`RuntimeBar`、重试、设置和登录入口 |
| `backend/src/sample_backend/main.py` | 移除 `demo_router` 的导入和 `app.include_router(demo_router)`，再移出 `api/demo.py`、`services/demo_jobs.py` | `create_desktop_app`、项目标识和业务路由注册 |
| `src/main/packaged-smoke.ts` | 删除 `checkDemo` 导入和调用，再移出 `src/main/demo-smoke.ts` | Vue 挂载、IPC、健康检查、日志和进程退出检查 |
| `backend/tests/` | 随示例移出 `test_demo.py`、`test_jobs.py`，补回自己的业务测试 | 其余通用测试和 `scripts/tests/` |
| 仅限生成的示例项目 | 清理完成后删除 `package.json` 的 `scripts.demo:remove` 和 `scripts/remove-demo.mjs`、`scripts/demo-files.json`、`scripts/lib/demo-preset.mjs` | 配置、开发、测试、打包和运行时校验脚本 |

保留 `src/preload`、`src/shared`、`src/main/index.ts`、后端 `__main__.py`、`framework.json` 和 `packages/` 下的两个运行时。若业务不需要某项桌面权限，在 [Main 入口](../src/main/index.ts) 从对应窗口的 `permissions` 移除，清理 Vue 调用并补测试。

## 验收和恢复

1. `pnpm check` 通过。启动后看到自己的首页、“HTTP 就绪”和“WebSocket 在线”。默认开发配置下查看 [FastAPI 文档](http://127.0.0.1:8765/docs)，确认不再出现回显和任务路由。启用账号后先登录，并用后端测试核对路由。
2. 停止开发服务。在目标平台执行 `pnpm build`，验证成品能打开、执行业务操作并正常退出。仅运行 `pnpm build:plain` 无法覆盖原生编译。
3. 需要恢复时，停止进程，比较备份和当前目录，按原相对路径恢复所需文件。若清理后有新改动，手动合并三个入口和 `package.json`。备份只含本次操作涉及的文件，不能独立运行。
4. **新首页、业务测试和成品验证都通过，且确认不再需要旧代码后**，才可删除这次备份。`pnpm clean` 只清构建产物，和示例清理是两件事。
