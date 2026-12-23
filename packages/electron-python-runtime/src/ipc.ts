import { app, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DesktopWindows } from './windows'
import type { BackendManager } from './backend-manager'

export function registerIpc(
  windows: DesktopWindows,
  backend: BackendManager,
  retryBackend: () => Promise<void>,
  developmentDataDirectory: string,
): void {
  ipcMain.on('backend:binary-subscribe', (event, active) => windows.watchBinary(event, active))
  ipcMain.on('backend:binary-ack', (event, id) => windows.ack(event, id))
  ipcMain.handle('system:open-window', (event, id: unknown) => {
    windows.authorize(event, 'openWindow')
    if (typeof id !== 'string' || id === 'main') throw new Error('Invalid window ID')
    windows.open(id)
  })
  ipcMain.handle('backend:state', event => {
    windows.authorize(event)
    return backend.state
  })
  ipcMain.handle('backend:status', (event) => {
    windows.authorize(event)
    return backend.status
  })
  ipcMain.handle('backend:diagnostics', (event) => {
    windows.authorize(event)
    return backend.diagnostic
  })
  ipcMain.handle('backend:retry', (event) => {
    windows.authorize(event, 'retry')
    return retryBackend()
  })
  ipcMain.handle('backend:request', (event, method: unknown, apiPath: unknown, body?: unknown) => {
    windows.authorize(event, 'request')
    if ((method !== 'GET' && method !== 'POST') || typeof apiPath !== 'string') {
      throw new Error('Invalid API request')
    }
    return backend.request(method, apiPath, body)
  })
  ipcMain.handle('system:select-file', async (event) => {
    const owner = windows.authorize(event, 'selectFile')
    const scope = await backend.requireDesktopGrant('desktop.files')
    const selection = await dialog.showOpenDialog(owner, { properties: ['openFile'] })
    if (selection.canceled) return null
    await backend.requireDesktopGrant('desktop.files', scope)
    return selection.filePaths[0]
  })
  // 日志内容也来自 Renderer，必须校验级别、模块名、长度和控制字符。
  ipcMain.handle('logging:write', (event, level: unknown, source: unknown, message: unknown) => {
    windows.authorize(event)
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
    windows.authorize(event, 'openLogs')
    await backend.requireDesktopGrant('desktop.logs')
    if (target !== 'python' && target !== 'electron') {
      throw new Error('Invalid log target')
    }
    // 开发 Python 是独立进程，日志与 Electron 不在同一个目录。
    const directory = app.isPackaged || target === 'electron'
      ? path.join(app.getPath('userData'), 'data', 'logs')
      : path.join(os.homedir(), developmentDataDirectory, 'logs')
    fs.mkdirSync(directory, { recursive: true })
    const error = await shell.openPath(directory)
    if (error) throw new Error(error)
  })
  ipcMain.handle('system:close-window', (event) => {
    windows.authorize(event).close()
  })
}
