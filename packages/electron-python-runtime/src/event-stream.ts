import WebSocket from 'ws'
import type { BackendEvent } from './bridge'
import type { BackendManager } from './backend-manager'

/** 全部窗口共用一条已验证的连接。HTTP 就绪与 WS 已连接是两件事。 */
export class EventStream {
  private socket: WebSocket | null = null
  private retryTimer?: ReturnType<typeof setTimeout>
  private watchdog?: ReturnType<typeof setTimeout>
  private retries = 0
  private generation = 0

  constructor(
    private readonly backend: BackendManager,
    private readonly publish: (event: BackendEvent) => void,
    private readonly binary: (frame: Uint8Array) => void,
  ) {}

  connect(): void {
    const endpoint = this.backend.baseUrl
    if (this.socket || this.retryTimer || !endpoint) return
    if (this.backend.status !== 'ready') return this.retryLater()
    if (!this.backend.canStream) return this.retryLater(true)
    this.backend.setStream('connecting')
    const socket = new WebSocket(endpoint.replace(/^http/, 'ws') + '/ws/events', {
      headers: this.backend.headers(), maxPayload: 8 * 1024 * 1024,
      handshakeTimeout: 5_000, perMessageDeflate: false,
    })
    this.socket = socket
    let verified = false
    let unauthorized = false
    const terminate = () => {
      if (this.socket === socket) socket.terminate()
    }
    // 后端空闲时每 10 秒心跳。连接后 5 秒内先等身份消息，收到有效消息后延长。
    this.watchdog = setTimeout(terminate, 5_000)
    socket.on('message', (data, isBinary) => {
      if (this.socket !== socket) return
      if (isBinary) {
        if (!verified || !Buffer.isBuffer(data)) return terminate()
        this.watchdog?.refresh()
        // Node 小 Buffer 可共用内存池。只将当前帧的有效区域交给页面。
        const bytes = data.byteLength === data.buffer.byteLength
          ? new Uint8Array(data.buffer) : new Uint8Array(data)
        this.binary(bytes)
        return
      }
      let message: BackendEvent
      try {
        message = JSON.parse(data.toString())
      } catch { return terminate() }
      if (!message || typeof message.event !== 'string' || !Number.isSafeInteger(message.sequence) ||
          !message.data || typeof message.data !== 'object' || Array.isArray(message.data)) return terminate()
      if (!verified) {
        if (message.event !== 'system.connected' || message.data.project !== this.backend.project ||
            message.data.protocol !== 1) return terminate()
        verified = true
        this.retries = 0
        clearTimeout(this.watchdog)
        this.watchdog = setTimeout(terminate, 25_000)
        this.backend.setStream('connected')
      }
      this.watchdog?.refresh()
      this.publish(message)
    })
    socket.on('unexpected-response', (_request, response) => {
      unauthorized = response.statusCode === 401 || response.statusCode === 403
      response.destroy()
      terminate()
    })
    socket.on('error', error => {
      if (this.socket === socket) console.warn('Python WebSocket:', error.message)
    })
    socket.on('close', code => {
      if (this.socket !== socket) return
      clearTimeout(this.watchdog)
      this.socket = null
      if ((unauthorized || code === 4401) && this.backend.state.account) {
        this.backend.expireAccount()
        return
      }
      this.retryLater()
    })
  }

  private retryLater(healthOnly = false): void {
    if (!this.backend.baseUrl || this.retryTimer) return
    // 未登录时只轮询 HTTP，及时发现后端退出或账号模式变更。
    this.backend.setStream(healthOnly ? 'offline' : 'reconnecting')
    const generation = this.generation
    const delay = healthOnly ? 5_000 : Math.min(1000 * (2 ** this.retries++), 10_000)
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = undefined
      // 开发后端可被另一个项目替换。每次重连前重新核对项目和协议。
      if (generation !== this.generation || !this.backend.baseUrl) return
      await this.backend.recheck()
      if (generation === this.generation) this.connect()
    }, delay)
  }

  stop(): void {
    this.generation++
    this.retries = 0
    clearTimeout(this.retryTimer)
    clearTimeout(this.watchdog)
    this.retryTimer = undefined
    const socket = this.socket
    this.socket = null
    socket?.terminate()
    this.backend.setStream('offline')
  }
}
