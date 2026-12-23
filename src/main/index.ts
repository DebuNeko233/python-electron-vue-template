/** Electron is responsible for desktop permissions and process ownership. */

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import appConfig from '../shared/app-config.json'
import { BackendManager } from './backend-manager'
import { EventStream } from './event-stream'
import { installLogging } from './logging'
import { runPackagedSmokeTest, runParentExitSmokeTest } from './packaged-smoke'
import type { BackendStatus } from '../shared/bridge'

const mainDirectory = path.dirname(fileURLToPath(import.meta.url))
let mainWindow: BrowserWindow | null = null
let closing = false
let allowQuit = false

// 仅允许一个桌面应用实例，避免重复占用配置和托管多个 Python 进程。
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })
}

function publishStatus(status: BackendStatus): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('backend:status', status)
  }
}

const backend = new BackendManager(publishStatus)
const stream = new EventStream(backend, (event) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('backend:event', event)
  }
})

// 合并连续点击“重新连接”触发的重试，避免并发重建 WebSocket/Python。
let retryPromise: Promise<void> | null = null

/** Manual retry also works when the developer started Python after Electron. */
function retryBackend(): Promise<void> {
  if (closing) return Promise.resolve()
  if (retryPromise) return retryPromise
  retryPromise = (async () => {
    stream.stop()
    await backend.stop()
    if (closing) return
    await backend.start()
    if (!closing) stream.connect()
  })().finally(() => { retryPromise = null })
  return retryPromise
}

// 每个 IPC 入口都必须确认消息来自当前窗口的主 frame，拒绝其他内容调用。
function checkSender(event: Electron.IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed() ||
      event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Unauthorized IPC sender')
  }
}

// Renderer 只能调用这些预先批准的 IPC；不能直接使用 Node.js 或传任意命令。
function registerIpc(): void {
  ipcMain.handle('backend:status', (event) => {
    checkSender(event)
    return backend.status
  })
  ipcMain.handle('backend:diagnostics', (event) => {
    checkSender(event)
    return backend.diagnostic
  })
  ipcMain.handle('backend:retry', (event) => {
    checkSender(event)
    return retryBackend()
  })
  ipcMain.handle('backend:request', (event, method: unknown, apiPath: unknown, body?: unknown) => {
    checkSender(event)
    if ((method !== 'GET' && method !== 'POST') || typeof apiPath !== 'string') {
      throw new Error('Invalid API request')
    }
    return backend.request(method, apiPath, body)
  })
  ipcMain.handle('system:select-file', async (event) => {
    checkSender(event)
    const selection = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'] })
    return selection.canceled ? null : selection.filePaths[0]
  })
  // 日志内容也来自 Renderer，必须校验级别、模块名、长度和控制字符。
  ipcMain.handle('logging:write', (event, level: unknown, source: unknown, message: unknown) => {
    checkSender(event)
    // Renderer content is untrusted: accept only short, single-line, text-only events.
    if ((level !== 'info' && level !== 'warn' && level !== 'error') ||
        typeof source !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.-]{0,39}$/.test(source) ||
        typeof message !== 'string' || message.length < 1 || message.length > 1000 ||
        /[\r\n\x00-\x1f\x7f]/.test(message)) {
      throw new Error('Invalid renderer log entry')
    }
    console[level]('[renderer:' + source + ']', message)
  })
  ipcMain.handle('system:open-logs', async (event, target: unknown = 'python') => {
    checkSender(event)
    if (target !== 'python' && target !== 'electron') {
      throw new Error('Invalid log target')
    }
    // 开发 Python 是独立进程，日志与 Electron 不在同一个目录。
    const directory = app.isPackaged || target === 'electron'
      ? path.join(app.getPath('userData'), 'data', 'logs')
      : path.join(os.homedir(), '.python-electron-vue-sample', 'logs')
    fs.mkdirSync(directory, { recursive: true })
    const error = await shell.openPath(directory)
    if (error) throw new Error(error)
  })
  ipcMain.handle('system:close-window', (event) => {
    checkSender(event)
    mainWindow?.close()
  })
}

function createWindow(show = true): BrowserWindow {
  mainWindow = new BrowserWindow({
    show,
    width: appConfig.width,
    height: appConfig.height,
    minWidth: 800,
    minHeight: 600,
    autoHideMenuBar: true,
    backgroundColor: '#f5f7fb',
    // 只经 Preload 暴露白名单 API：Renderer 保持沙箱、上下文隔离和无 Node 权限。
    webPreferences: {
      preload: path.join(mainDirectory, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  const developmentUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
  // 禁止网页内容擅自打开新窗口或导航至任意外部地址。
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const indexFile = path.join(mainDirectory, '../renderer/index.html')
    const allowedFile = pathToFileURL(indexFile).href
    if (url !== allowedFile && !(developmentUrl && url.startsWith(developmentUrl))) {
      event.preventDefault()
    }
  })
  if (developmentUrl) {
    void mainWindow.loadURL(developmentUrl)
  } else {
    void mainWindow.loadFile(path.join(mainDirectory, '../renderer/index.html'))
  }
  const createdWindow = mainWindow
  mainWindow.on('closed', () => { mainWindow = null })
  return createdWindow
}

async function startBackend(): Promise<void> {
  try {
    await backend.start()
    if (!closing && !retryPromise) stream.connect()
  } catch (error) {
    if (closing || retryPromise) return
    console.error('Python startup failed. Read the backend log for details:', error)
    publishStatus('failed')
  }
}

app.on('window-all-closed', () => app.quit())
// 正式退出前必须先停 WebSocket 和本应用拥有的 Python，再允许 Electron 真正退出。
app.on('before-quit', (event) => {
  if (allowQuit) return
  event.preventDefault()
  // 连续退出也必须等待同一个停机过程。
  if (closing) return
  closing = true
  stream.stop()
  void backend.stop().catch(error => console.error('Shutdown failed:', error)).finally(() => {
    allowQuit = true
    app.quit()
  })
})

// 冒烟测试只在 CI 打包程序中运行；正常启动才创建可见窗口和后端连接。
app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return
  installLogging()
  if (process.argv.includes('--smoke-parent-exit')) {
    void runParentExitSmokeTest(backend)
    return
  }
  registerIpc()
  if (process.argv.includes('--smoke-test')) {
    void runPackagedSmokeTest(backend, () => createWindow(false))
    return
  }
  createWindow()
  void startBackend()
})
