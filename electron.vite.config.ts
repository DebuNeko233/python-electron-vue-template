import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import pkg from './package.json'
import { resolve } from 'node:path'

// Main（进程控制）、Preload（安全 IPC 桥）、Renderer（Vue 页面）分别构建。
const hardened = process.env.APP_HARDEN_BUILD === '1'
// 除 ws 外，纯 JS 依赖随主入口编译，不依赖额外的 node_modules 白名单。
const bundled = ['electron-python-runtime', 'electron-updater', ...Object.keys(pkg.dependencies).filter(name => name !== 'ws')]
const release = hardened ? { minify: true, sourcemap: false } : {}

export default defineConfig({
  main: {
    define: {
      ...(hardened ? { 'process.env.ELECTRON_RENDERER_URL': 'undefined' } : {}),
      'process.env.APP_ENABLE_UPDATES': JSON.stringify(process.env.APP_ENABLE_UPDATES === '1' ? '1' : '0'),
    },
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
    build: {
      ...release,
      // 发行版使用独立的 CJS 入口，开发模式仍使用原有的 ESM。
      rollupOptions: {
        input: resolve('src/main/index.ts'),
        ...(hardened ? { output: { format: 'cjs', entryFileNames: 'index.cjs', codeSplitting: false } } : {}),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
    build: {
      // 保留沙箱预加载脚本，不依赖额外文件或运行时加载器。
      ...release,
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        // 输出名须与 BrowserWindow 的 preload 路径一致。
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [vue()],
    build: { ...release, rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
})
