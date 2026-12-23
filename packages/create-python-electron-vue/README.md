# create-python-electron-vue

使用 Node.js 22.12 或更新版本。在模板根目录运行 `node packages/create-python-electron-vue/pack.mjs`，把 `dist/modules/` 中生成的脚手架压缩包复制到工作目录。以下命令的文件名以本地版本为准。

```sh
npx --yes ./create-python-electron-vue-0.2.0.tgz my-app
```

用方向键选择精简版或示例版，按空格勾选 SQLite、账号权限、本地崩溃记录、自动更新，按 Enter 确认，Esc 返回。默认只启用本地崩溃记录。进入新项目，按向导输出的命令启动。

## 用参数创建带账号的应用

```sh
npx --yes ./create-python-electron-vue-0.2.0.tgz orbit --features accounts,crash-reports --yes
cd orbit
pnpm install
pnpm account:add developer
pnpm dev
```

第一个 `--yes` 用于 npx，末尾的 `--yes` 跳过向导。启用账号会自动启用 SQLite，开户时按提示输入密码。`--features none` 关闭全部可选功能。启用 `updates` 时用 `--update-url` 提供 HTTPS 发行目录。

## 创建后

- 在新项目执行 `pnpm configure` 修改功能和窗口配置，用 `pnpm project:info` 核对。
- 使用 `--preset demo` 创建项目后，可用 `pnpm demo:remove` 预览示例清理。
- 在上级目录运行 `npx --yes ./create-python-electron-vue-0.2.0.tgz upgrade my-app` 预览升级。指定 `--module python` 或 `--module electron` 可只升级一端，末尾添加 `--yes` 执行替换和备份。
