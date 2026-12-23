/** One WebSocket connection shared by all Vue components. */

import WebSocket from 'ws'
import type { BackendEvent } from '../shared/bridge'
import type { BackendManager } from './backend-manager'

export class EventStream {
  private socket: WebSocket | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retries = 0

  constructor(
    private readonly backend: BackendManager,
    private readonly publish: (event: BackendEvent) => void,
  ) {}

  connect(): void {
    // 已连接或正在连接时不创建第二条 WebSocket，所有 Vue 组件共享同一通道。
    const endpoint = this.backend.baseUrl
    if (this.socket || !endpoint) return
    const url = endpoint.replace(/^http/, 'ws') + '/ws/events'

    // 打包版 WebSocket 需要与 HTTP 相同的会话令牌；开发版令牌为空。
    const headers = this.backend.token ? { 'x-session-token': this.backend.token } : {}
    const socket = new WebSocket(url, { headers })
    this.socket = socket
    socket.on('open', () => {
      if (this.socket !== socket) return
      this.retries = 0
      this.backend.connected()
    })
    socket.on('message', (data) => {
      if (this.socket !== socket) return
      try {
        const event = JSON.parse(data.toString()) as BackendEvent
        if (typeof event.event === 'string' && typeof event.sequence === 'number') {
          this.publish(event)
        }
      } catch (error) {
        console.warn('Bad WebSocket message:', error)
      }
    })
    socket.on('error', (error) => {
      if (this.socket === socket) console.warn('Python WebSocket:', error.message)
    })
    socket.on('close', () => {
      // Ignore late close notifications from a connection that was replaced.
      if (this.socket !== socket) return
      this.socket = null
      this.backend.disconnected()
      this.retryLater()
    })
  }

  private retryLater(): void {
    // 托管 Python 退出后动态端口失效，等用户重启。开发端口固定，可继续重试。
    if (!this.backend.baseUrl || this.retryTimer) return
    // 指数退避，上限 10 秒；不让短暂断网变成密集重连。
    const milliseconds = Math.min(1000 * (2 ** this.retries++), 10_000)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.connect()
    }, milliseconds)
  }

  stop(): void {
    // 显式停止时禁止自动重连，尤其是在 Electron 正在退出时。
    this.retries = 0
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    const socket = this.socket
    this.socket = null
    socket?.close()
  }
}
