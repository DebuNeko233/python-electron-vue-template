import { app, crashReporter, type BrowserWindow } from 'electron'
import path from 'node:path'
import { BackendManager } from './backend-manager'
import { EventStream } from './event-stream'
import { registerIpc } from './ipc'
import { installLogging } from './logging'
import { DesktopWindows, type WindowDefinition } from './windows'
import type { BackendState, BackendStatus } from './bridge'

export { BackendManager }
export type { WindowDefinition, Permission } from './windows'

export interface DesktopPlugin {
  name: string
  setup(context: {
    openWindow(id: string): BrowserWindow
    state(): BackendState
  }): void | (() => void)
}

export interface DesktopOptions {
  project: string
  developmentDataDirectory: string
  developmentUrl?: string
  renderer: string
  preload: string
  windows: Record<string, WindowDefinition> & { main: WindowDefinition }
  plugins?: readonly DesktopPlugin[]
  onReady?: () => unknown
  crashReports?: boolean
  smoke?: {
    release(backend: BackendManager, createHiddenWindow: () => BrowserWindow): Promise<void>
    parentExit(backend: BackendManager): Promise<void>
  }
}

/** 应用只传入声明、入口与可信扩展，不负责主进程和 Python 的启停顺序。 */
export function startDesktop(options: DesktopOptions): void {
  const smokeRun = options.smoke && process.argv.includes('--smoke-test')
  const report = process.env.APP_SMOKE_REPORT
  // Linux 无显示环境可能不支持单实例锁的本地套接字。只允许使用独立测试目录的冒烟进程绕过锁。
  const isolated = smokeRun && app.isPackaged && process.platform === 'linux' && report &&
    app.getPath('userData') === path.resolve(path.dirname(report), 'profile')
  if (!isolated && !app.requestSingleInstanceLock()) return app.quit()
  if (options.crashReports !== false) crashReporter.start({ uploadToServer: false })
  const windows = new DesktopWindows({
    ...options,
    developmentUrl: app.isPackaged ? undefined : options.developmentUrl,
  })
  const disposers: Array<() => void> = []
  let closing = false
  let allowQuit = false
  let retryPromise: Promise<void> | null = null
  let lastStatus: BackendStatus | undefined
  let lastAccount: string | null = null
  let lastAccounts = false

  const backend = new BackendManager(options.project, state => {
    const accountChanged = lastAccount !== state.account || lastAccounts !== state.accounts
    lastAccounts = state.accounts
    lastAccount = state.account
    windows.publishState(state, lastStatus !== state.status)
    lastStatus = state.status
    if (accountChanged || state.status === 'failed' || state.status === 'stopping') {
      stream.stop()
      windows.discardFrames()
      if (!closing && (state.status === 'offline' || state.status === 'ready')) stream.connect()
    }
  })
  const stream = new EventStream(backend, message => windows.publishEvent(message),
    data => windows.publishBinary(data))

  function retryBackend(): Promise<void> {
    if (closing) return Promise.resolve()
    if (retryPromise) return retryPromise
    retryPromise = (async () => {
      stream.stop()
      windows.discardFrames()
      await backend.stop()
      if (closing) return
      await backend.start()
      if (!closing) stream.connect()
    })().finally(() => { retryPromise = null })
    return retryPromise
  }

  app.on('second-instance', () => windows.focusMain())
  if (!smokeRun) app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    if (allowQuit) return
    event.preventDefault()
    if (closing) return
    closing = true
    stream.stop()
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { console.error('Desktop plugin cleanup failed') }
    }
    void backend.stop().catch(error => console.error('Shutdown failed:', error)).finally(() => {
      allowQuit = true
      app.quit()
    })
  })

  void app.whenReady().then(async () => {
    if (closing) return
    installLogging()
    if (options.smoke && process.argv.includes('--smoke-parent-exit')) {
      return options.smoke.parentExit(backend)
    }
    registerIpc(windows, backend, retryBackend, options.developmentDataDirectory)
    if (options.smoke && smokeRun) {
      return options.smoke.release(backend, () => {
        stream.connect()
        return windows.open('main', false)
      })
    }
    // 插件必须由业务入口静态导入，拒绝从配置文件、页面或网络加载主进程代码。
    const names = new Set<string>()
    for (const plugin of options.plugins ?? []) {
      if (names.has(plugin.name)) throw new Error('Duplicate desktop plugin: ' + plugin.name)
      names.add(plugin.name)
      const dispose = plugin.setup({ openWindow: id => windows.open(id), state: () => backend.state })
      if (dispose) disposers.push(dispose)
    }
    windows.open('main')
    void Promise.resolve().then(() => options.onReady?.()).catch(() => console.error('Ready hook failed'))
    try {
      await backend.start()
      if (!closing && !retryPromise) stream.connect()
    } catch (error) {
      if (!closing && !retryPromise) console.error('Python startup failed:', error)
    }
  }).catch(error => {
    console.error('Desktop startup failed:', error)
    app.quit()
  })
}
