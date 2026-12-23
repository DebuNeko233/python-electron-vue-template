/** 打包后的真实进程测试。基础检查独立于示例页面和业务 API。 */
import { app, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import path from 'node:path'
import type { BackendManager } from 'electron-python-runtime/main'
import { checkDemo } from './demo-smoke'

export async function runPackagedSmokeTest(
  backend: BackendManager,
  createHiddenWindow: () => BrowserWindow,
): Promise<void> {
  let exitCode = 1
  let pythonPid: number | null = null
  let browser: BrowserWindow | undefined
  let failure = ''
  try {
    if (!app.isPackaged) throw new Error('Packaged smoke test requires a release build')
    // 窗口可能先于 Python 可用，实际并发发出首个请求。
    const [, health] = await Promise.all([
      backend.start(),
      backend.request('GET', '/api/health') as Promise<{ status: string }>,
    ])
    pythonPid = backend.ownedPid
    if (backend.status !== 'ready') throw new Error('Python did not report READY')
    if (health.status !== 'ready') throw new Error('Python health check failed')
    // 同一条健康检查再从页面调用，覆盖 Vue 启动、Preload 和 IPC 主窗口授权。
    browser = createHiddenWindow()
    await browser.webContents.executeJavaScript(`(async () => {
      if (!document.querySelector('#app[data-v-app]')?.hasChildNodes()) {
        throw new Error('Vue application did not mount')
      }
      const health = await window.desktop.backend.request('GET', '/api/health')
      if (health?.status !== 'ready') throw new Error('Renderer health check failed')
      await window.desktop.logging.write('info', 'SmokeTest', 'Renderer log IPC roundtrip')
    })()`)
    // 账号模式下不会生成测试账号，未登录时应保持事件连接关闭。
    if (backend.state.accounts) {
      if (backend.state.websocket !== 'offline') throw new Error('Unauthenticated stream opened')
    } else {
      const deadline = Date.now() + 8_000
      while (backend.state.websocket !== 'connected') {
        if (Date.now() > deadline) throw new Error('Packaged WebSocket handshake failed')
        await pause(50)
      }
    }
    await checkDemo(browser)
    const electronLog = path.join(app.getPath('userData'), 'data', 'logs', 'electron.log')
    if (!fs.readFileSync(electronLog, 'utf8').includes('[renderer:SmokeTest] Renderer log IPC roundtrip')) {
      throw new Error('Renderer log was not persisted into electron.log')
    }
    console.info('Packaged Electron and Python communication succeeded')
    exitCode = 0
  } catch (error) {
    failure = String(error)
    console.error('Packaged Electron smoke test failed:', error)
  } finally {
    browser?.destroy()
    await backend.stop()
    const report = process.env.APP_SMOKE_REPORT
    if (report) {
      try {
        fs.writeFileSync(report, JSON.stringify({ exitCode, pythonPid, failure }), 'utf8')
      } catch (error) {
        console.error('Could not write smoke test report:', error)
        exitCode = 1
      }
    }
    app.exit(exitCode)
  }
}

/**
 * The companion integration test kills this Electron process with taskkill /F,
 * WITHOUT terminating its children. The Python parent watchdog must detect
 * that exit and shut down independently.
 */
export async function runParentExitSmokeTest(backend: BackendManager): Promise<void> {
  try {
    if (!app.isPackaged) throw new Error('Requires a packaged Electron executable')
    const report = process.env.APP_SMOKE_REPORT
    if (!report) throw new Error('Missing APP_SMOKE_REPORT')
    await backend.start()
    if (backend.status !== 'ready' || !backend.ownedPid) {
      throw new Error('Python backend failed to start')
    }
    fs.writeFileSync(report, JSON.stringify({ pythonPid: backend.ownedPid }), 'utf8')
    // Keep the main process alive until the test kills it using taskkill /F.
    setInterval(() => {}, 5_000)
  } catch (error) {
    console.error('Parent-exit test setup failed:', error)
    await backend.stop()
    app.exit(1)
  }
}
