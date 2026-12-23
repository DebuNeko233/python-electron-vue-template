# create-python-electron-vue

在模板根目录运行 `node packages/create-python-electron-vue/pack.mjs`。把生成的 `dist/modules/create-python-electron-vue-0.2.0.tgz` 拷到工作目录，无需安装模板依赖即可创建项目。

```sh
npx --yes ./create-python-electron-vue-0.2.0.tgz my-app --preset minimal --yes
cd my-app
pnpm install
pnpm dev
```

去掉 `--yes` 进入向导。选 `--preset demo` 生成带通信示例的项目，体验后执行 `pnpm demo:remove` 预览清理。项目内可使用 `pnpm configure` 和 `pnpm project:info`。在上级目录用新版压缩包执行 `upgrade my-app` 预览升级，增加 `--module python` 或 `--module electron` 只升级一端，增加 `--yes` 执行替换和备份。

要求 Node.js 22.12 或更新版本。只在可信来源获取脚手架，打包和创建命令都不会发布到注册表。
