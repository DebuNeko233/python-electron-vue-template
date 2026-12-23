import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge } from './bridge'

// 不转发原始 event，避免页面通过 sender 获取额外的 IPC 权限。
function subscribe<T>(channel: string, listener: (value: T) => void) {
  const handler = (_: Electron.IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

export function installDesktopBridge(): void {
  const listeners = new Set<(data: Uint8Array, skipped: number) => void>()
  ipcRenderer.on('backend:binary', (_event, id: number, data: Uint8Array, skipped: number) => {
    try {
      for (const listener of listeners) listener(data, skipped)
    } finally {
      // 只确认同步交付。阻塞的渲染器最多积压一帧，旧帧由最新值替代。
      ipcRenderer.send('backend:binary-ack', id)
    }
  })
  const desktop: DesktopBridge = {
    backend: {
      request: (method, path, body) => ipcRenderer.invoke('backend:request', method, path, body),
      onEvent: listener => subscribe('backend:event', listener),
      onStatus: listener => subscribe('backend:status', listener),
      onState: listener => subscribe('backend:state', listener),
      onBinary(listener) {
        listeners.add(listener)
        if (listeners.size === 1) ipcRenderer.send('backend:binary-subscribe', true)
        return () => {
          listeners.delete(listener)
          if (!listeners.size) ipcRenderer.send('backend:binary-subscribe', false)
        }
      },
      state: () => ipcRenderer.invoke('backend:state'),
      status: () => ipcRenderer.invoke('backend:status'),
      diagnostics: () => ipcRenderer.invoke('backend:diagnostics'),
      retry: () => ipcRenderer.invoke('backend:retry'),
    },
    logging: {
      write: (level, source, message) => ipcRenderer.invoke('logging:write', level, source, message),
    },
    system: {
      selectFile: () => ipcRenderer.invoke('system:select-file'),
      openLogs: target => ipcRenderer.invoke('system:open-logs', target),
      openWindow: id => ipcRenderer.invoke('system:open-window', id),
      closeWindow: () => ipcRenderer.invoke('system:close-window'),
    },
  }
  contextBridge.exposeInMainWorld('desktop', desktop)
}
