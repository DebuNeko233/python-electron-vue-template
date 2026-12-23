import { BrowserWindow } from 'electron'
import { pathToFileURL } from 'node:url'
import type { BackendState, BackendEvent } from './bridge'

export type Permission = 'openWindow' | 'selectFile' | 'openLogs' | 'request' | 'retry' | 'events' | 'binary'
export interface WindowDefinition {
  width: number
  height: number
  permissions?: readonly Permission[]
}

interface Entry {
  window: BrowserWindow
  permissions: ReadonlySet<Permission>
  frames?: FrameChannel
}

interface WindowOptions {
  preload: string
  renderer: string
  developmentUrl?: string
  windows: Record<string, WindowDefinition>
}

/** 一帧待确认、一帧待发送，防止繁忙的渲染器使主进程的 IPC 队列无限增长。 */
export class FrameChannel {
  private inflight?: number
  private next?: Uint8Array
  private skipped = 0

  constructor(private readonly send: (frame: Uint8Array, skipped: number) => number) {}

  push(frame: Uint8Array): void {
    if (this.inflight !== undefined) {
      if (this.next) this.skipped++
      this.next = frame
      return
    }
    this.inflight = this.send(frame, this.skipped)
    this.skipped = 0
  }

  discard(): void {
    this.next = undefined
    this.skipped = 0
  }

  ack(id: number): void {
    if (this.inflight !== id) return
    this.inflight = undefined
    const next = this.next
    this.next = undefined
    if (next) this.push(next)
  }
}

type Sender = Pick<Electron.IpcMainEvent, 'sender' | 'senderFrame'>

export class DesktopWindows {
  private readonly entries = new Map<string, Entry>()
  private nextFrame = 0
  private readonly base: URL

  constructor(private readonly options: WindowOptions) {
    this.base = options.developmentUrl ? new URL(options.developmentUrl) : pathToFileURL(options.renderer)
  }

  focusMain(): void {
    const window = this.entries.get('main')?.window
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.focus()
  }

  open(id: string, show = true): BrowserWindow {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
        !Object.hasOwn(this.options.windows, id)) throw new Error('Unknown desktop window')
    const previous = this.entries.get(id)?.window
    if (previous && !previous.isDestroyed()) {
      if (previous.isMinimized()) previous.restore()
      previous.focus()
      return previous
    }
    const { width, height, permissions } = this.options.windows[id]
    const window = new BrowserWindow({
      show, width, height, minWidth: id === 'main' ? 800 : 480, minHeight: id === 'main' ? 600 : 450,
      autoHideMenuBar: true, backgroundColor: '#f5f7fb',
      parent: id === 'main' ? undefined : this.entries.get('main')?.window,
      webPreferences: {
        preload: this.options.preload, contextIsolation: true, sandbox: true, nodeIntegration: false,
      },
    })
    const entry: Entry = { window, permissions: new Set(permissions) }
    this.entries.set(id, entry)
    const destination = new URL(this.base)
    if (id !== 'main') destination.hash = id
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // 页面无需切换文档。禁止外部 URL 和前缀相似的开发地址，应用内 hash 导航不受影响。
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.on('will-redirect', event => event.preventDefault())
    window.webContents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) entry.frames = undefined
    })
    window.on('closed', () => {
      if (this.entries.get(id) === entry) this.entries.delete(id)
      if (id === 'main') {
        for (const child of this.entries.values()) child.window.destroy()
      }
    })
    void window.loadURL(destination.href).catch(() => console.error('Window load failed:', id))
    return window
  }

  // 权限绑定创建时的 WebContents 和主 frame，不能通过修改 hash 切换窗口角色。
  private find(event: Sender, permission?: Permission): Entry | undefined {
    for (const entry of this.entries.values()) {
      const { window, permissions } = entry
      if (window.isDestroyed() || event.sender !== window.webContents ||
          !event.senderFrame || event.senderFrame !== window.webContents.mainFrame) continue
      if (permission && !permissions.has(permission)) return
      return entry
    }
  }

  authorize(event: Sender, permission?: Permission): BrowserWindow {
    const entry = this.find(event, permission)
    if (!entry) throw new Error('Unauthorized IPC sender')
    return entry.window
  }

  watchBinary(event: Sender, active: unknown): void {
    const entry = this.find(event, 'binary')
    if (!entry || typeof active !== 'boolean') return
    if (!active) entry.frames = undefined
    else entry.frames ??= new FrameChannel((frame, skipped) => {
      const id = ++this.nextFrame
      entry.window.webContents.send('backend:binary', id, frame, skipped)
      return id
    })
  }

  ack(event: Sender, id: number): void {
    this.find(event, 'binary')?.frames?.ack(id)
  }

  discardFrames(): void {
    for (const entry of this.entries.values()) entry.frames?.discard()
  }

  publishBinary(data: Uint8Array): void {
    for (const entry of this.entries.values()) {
      if (!entry.window.isDestroyed()) entry.frames?.push(data)
    }
  }

  publishEvent(message: BackendEvent): void {
    for (const { window, permissions } of this.entries.values()) {
      if (!window.isDestroyed() && permissions.has('events')) window.webContents.send('backend:event', message)
    }
  }

  publishState(state: BackendState, statusChanged: boolean): void {
    // 重连不等于账号变更。前一条连接的待发帧也必须在下一次 ACK 前清空。
    if (state.websocket === 'reconnecting') this.discardFrames()
    for (const { window } of this.entries.values()) {
      if (window.isDestroyed()) continue
      window.webContents.send('backend:state', state)
      if (statusChanged) window.webContents.send('backend:status', state.status)
    }
  }
}
