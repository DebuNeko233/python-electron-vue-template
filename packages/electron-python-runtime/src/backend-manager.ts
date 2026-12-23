import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { app } from 'electron'
import type { BackendState, BackendStatus } from './bridge'

// 就绪文件由 Python 原子写入；pid/session_id 防止误连到其他本机服务。
interface ReadyMessage { port: number; pid: number; session_id: string }
interface Manifest { python: string }
class WrongProject extends Error { constructor() { super('Python project or protocol mismatch') } }

function exited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null
}

// 使用一次性 exit 监听并在超时后移除，防止关闭过程中遗留监听器。
function waitForExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (exited(child)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), ms)
    const listener = () => finish(true)
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      child.off('exit', listener)
      resolve(ok)
    }
    child.once('exit', listener)
  })
}

/** Owns Python only in packaged mode. Development backends remain independent. */
export class BackendManager {
  private child: ChildProcess | null = null
  private endpoint = ''
  private sessionToken = ''
  private controlToken = ''
  private readyFile = ''
  // 一轮启动握手及其所有 HTTP 请求共用一个取消信号，停机请求单独发送。
  private session = new AbortController()
  private startPromise: Promise<void> | null = null
  private stopPromise: Promise<void> | null = null
  private get stopping(): boolean { return this.stopPromise !== null }
  private currentStatus: BackendStatus = 'starting'
  private latestError = ''

  private websocket: BackendState['websocket'] = 'offline'
  private accounts = false
  private account: string | null = null
  private userToken = ''
  private permissions: string[] = []
  private identity = new AbortController()

  constructor(
    readonly project: string,
    private readonly notify: (state: BackendState) => void,
  ) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(project)) throw new Error('Invalid Python module')
  }

  get status(): BackendStatus { return this.currentStatus }
  get diagnostic(): string { return this.latestError }
  get ownedPid(): number | null { return this.child?.pid ?? null }
  get baseUrl(): string | null { return this.stopping ? null : this.endpoint || null }
  get canStream(): boolean {
    return this.currentStatus === 'ready' && (!this.accounts || !!this.userToken)
  }

  get state(): BackendState {
    const status = this.status
    return {
      status,
      process: !app.isPackaged ? 'external' :
        status === 'failed' ? 'failed' : status === 'stopping' ? 'stopping' :
          status === 'starting' ? 'starting' : this.child ? 'running' : 'stopped',
      http: status === 'ready' ? 'ready' : status === 'starting' ? 'checking' : 'offline',
      websocket: this.websocket,
      accounts: this.accounts,
      account: this.account,
      permissions: this.permissions.slice(),
    }
  }

  setStream(status: BackendState['websocket']): void {
    if (this.websocket === status) return
    this.websocket = status
    this.notify(this.state)
  }

  private change(status: BackendStatus): void {
    if (status === 'ready') this.latestError = ''
    if (status === 'failed' || status === 'stopping') this.websocket = 'offline'
    this.currentStatus = status
    this.notify(this.state)
  }

  // 用户会话仅限主进程。换人时同时作废旧用户仍在途的请求。
  private setAccount(account: string | null, token = '', permissions: string[] = []): void {
    this.identity.abort()
    this.identity = new AbortController()
    this.account = account
    this.userToken = token
    this.permissions = permissions
    this.websocket = 'offline'
    this.notify(this.state)
  }

  expireAccount(): void {
    if (this.account) this.setAccount(null)
  }

  async requireDesktopGrant(
    grant: 'desktop.logs' | 'desktop.files',
    scope = AbortSignal.any([this.session.signal, this.identity.signal]),
  ): Promise<AbortSignal> {
    scope.throwIfAborted()
    if (this.status !== 'ready') throw new Error('Desktop permission denied')
    if (this.accounts) {
      if (!this.account || !this.permissions.includes(grant)) throw new Error('Desktop permission denied')
      // 事件流可能已中断，不能只依赖 WS 的过期通知或登录时缓存的权限。
      const profile = await this.request('GET', '/api/accounts/me') as Record<string, unknown>
      scope.throwIfAborted()
      if (profile?.username !== this.account || !Array.isArray(profile.permissions) ||
          !profile.permissions.includes(grant)) throw new Error('Desktop permission denied')
    }
    return scope
  }

  headers(includeUser = true): Record<string, string> {
    const headers: Record<string, string> = { 'x-desktop-project': this.project }
    if (this.sessionToken) headers['x-session-token'] = this.sessionToken
    if (includeUser && this.userToken) headers['x-user-token'] = this.userToken
    return headers
  }

  // 不信任清单中的路径：必须解析到随应用分发的 backend 目录内部。
  private packagedPython(): string {
    const root = path.join(process.resourcesPath, 'backend')
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')) as Manifest
    const executable = path.resolve(root, manifest.python)
    const relative = path.relative(root, executable)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Invalid Python location in manifest')
    }
    if (!fs.existsSync(executable)) throw new Error('Bundled Python missing: ' + executable)
    return executable
  }

  start(): Promise<void> {
    if (this.stopping) return Promise.resolve()
    if (this.startPromise) return this.startPromise
    // 同一轮启动共享握手。退出或重连时，旧任务不能清除新任务的状态。
    if (this.session.signal.aborted) this.session = new AbortController()
    const pending = this.startBackend(this.session.signal).finally(() => {
      if (this.startPromise === pending) this.startPromise = null
    })
    this.startPromise = pending
    return pending
  }

  private spawnBackend(): { child: ChildProcess; sessionId: string } {
    const python = this.packagedPython()
    // 每次启动生成新的会话/控制令牌，前者用于 API，后者仅用于停机。
    const sessionId = randomUUID()
    const startupDirectory = path.join(app.getPath('userData'), 'startup')
    fs.mkdirSync(startupDirectory, { recursive: true })
    this.readyFile = path.join(startupDirectory, sessionId + '.json')
    this.sessionToken = randomBytes(32).toString('hex')
    this.controlToken = randomBytes(32).toString('hex')

    // -I 禁用用户级包路径；APP_PARENT_PID 使 Python 能察觉 Electron 意外退出。
    const child = spawn(python, ['-IB', '-m', this.project], {
      cwd: path.dirname(python),
      // 在 POSIX 下单独建进程组，确保超时兜底时也能回收本次启动的计算进程。
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...process.env,
        APP_PARENT_PID: String(process.pid),
        APP_SESSION_ID: sessionId,
        APP_SESSION_TOKEN: this.sessionToken,
        APP_CONTROL_TOKEN: this.controlToken,
        APP_READY_FILE: this.readyFile,
        APP_DATA_DIR: path.join(app.getPath('userData'), 'data'),
        APP_RESOURCE_DIR: path.join(process.resourcesPath, 'backend', 'assets'),
        PYTHONNOUSERSITE: '1',
      },
    })
    return { child, sessionId }
  }

  private async startBackend(signal: AbortSignal): Promise<void> {
    // 开发时 Python 由单独终端拥有；Electron 只能连接，绝不能代替用户管理它。
    if (!app.isPackaged) {
      this.endpoint = 'http://127.0.0.1:8765'
      await this.recheck()
      return
    }
    if (this.child) return
    this.change('starting')
    let child: ChildProcess
    let sessionId: string
    try {
      const launched = this.spawnBackend()
      child = launched.child
      sessionId = launched.sessionId
    } catch (error) {
      // 目录不可写、清单错误和同步 spawn 失败时也必须退出 starting 并允许重试。
      const code = (error as NodeJS.ErrnoException).code
      this.latestError = 'Python startup failed: ' + (code ?? 'check backend manifest and data directory')
      this.sessionToken = ''
      this.controlToken = ''
      this.removeReadyFile()
      this.change('failed')
      throw new Error(this.latestError, { cause: error })
    }
    this.child = child
    // 只提取常见导入错误类别，避免把原始 stderr 中的路径或会话信息交给页面和日志。
    let startupError = ''
    child.stderr?.on('data', (data: Buffer) => {
      if (this.child !== child || this.currentStatus !== 'starting') return
      const category = data.toString().match(/^(ModuleNotFoundError|ImportError|OSError|SyntaxError):/m)
      if (category) startupError = category[1]
    })
    let failure: Error | null = null
    child.on('error', (error: NodeJS.ErrnoException) => {
      failure = new Error('Python launch failed: ' + (error.code ?? 'unknown'))
    })
    child.once('exit', (code, exitSignal) => {
      if (this.child !== child) return
      this.child = null
      if (this.stopping) return
      const exit = code === null ? String(exitSignal) : code + ' / 0x' + (code >>> 0).toString(16)
      failure = new Error('Python exited (' + exit + ')' + (startupError ? ': ' + startupError : ''))
      this.endpoint = ''
      if (this.currentStatus !== 'starting') {
        this.session.abort()
        this.expireAccount()
        this.latestError = failure.message
        console.error(this.latestError)
        this.change('failed')
      }
    })

    try {
      // 就绪握手不仅验证端口，还校验进程 PID 与本次随机会话 ID。
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        if (signal.aborted) return
        if (failure) throw failure
        if (exited(child)) throw new Error('Python exited before becoming ready')
        if (fs.existsSync(this.readyFile)) {
          const ready = JSON.parse(fs.readFileSync(this.readyFile, 'utf8')) as ReadyMessage
          if (ready.pid !== child.pid || ready.session_id !== sessionId ||
              !Number.isInteger(ready.port) || ready.port <= 0 || ready.port > 65535) {
            throw new Error('Invalid Python startup handshake')
          }
          this.endpoint = 'http://127.0.0.1:' + ready.port
          // 有就绪文件不等于 HTTP 已可用；健康检查成功后才报告 ready。
          await this.health()
          if (signal.aborted) return
          if (failure) throw failure
          this.change('ready')
          return
        }
        await pause(150, undefined, { signal })
      }
      throw new Error('Python startup timeout')
    } catch (error) {
      if (signal.aborted) return
      const reason = failure ?? error
      await this.stop()
      this.latestError = String(reason)
      this.change('failed')
      throw reason
    } finally {
      if (!signal.aborted) this.removeReadyFile()
    }
  }

  private removeReadyFile(): void {
    if (this.readyFile) {
      try { fs.rmSync(this.readyFile, { force: true }) } catch { /* optional cleanup */ }
      this.readyFile = ''
    }
  }

  // 每轮重连都重新验证开发端口上的应用身份。响应状态码不能证明项目身份。
  async recheck(): Promise<boolean> {
    const signal = this.session.signal
    if (!this.baseUrl || signal.aborted) return false
    try {
      const previousMode = this.accounts
      await this.health()
      if (signal.aborted) return false
      if (this.status !== 'ready' || this.accounts !== previousMode) this.change('ready')
      return true
    } catch (error) {
      if (signal.aborted) return false
      this.disconnect(error)
      return false
    }
  }

  private disconnect(error: unknown): void {
    this.latestError = error instanceof WrongProject
      ? '后端身份不匹配。请确认当前端口运行的是本项目的 Python 服务。'
      : '无法连接 Python 服务。请检查后端是否启动。'
    this.change('offline')
    this.expireAccount()
  }

  private async health(): Promise<void> {
    const signal = AbortSignal.any([this.session.signal, AbortSignal.timeout(2_000)])
    const response = await fetch(this.endpoint + '/api/health', {
      headers: this.headers(false), signal, redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401) throw new WrongProject()
      throw new Error('Python health check failed: ' + response.status)
    }
    const data = await response.json().catch(() => null) as Record<string, unknown> | null
    signal.throwIfAborted()
    if (data?.status !== 'ready' || data.project !== this.project || data.protocol !== 1 ||
        typeof data.version !== 'string' || !data.version) throw new WrongProject()
    this.accounts = data.accounts === true
    if (!this.accounts && this.account) this.setAccount(null)
  }

  async request(method: 'GET' | 'POST', apiPath: string, body?: unknown): Promise<unknown> {
    // Renderer 提供的路径必须在白名单范围内，避免借主进程发任意本机请求。
    if (!/^\/api\/[a-zA-Z0-9/_-]+$/.test(apiPath) || apiPath.includes('..')) {
      throw new Error('Invalid API path')
    }
    const json = body === undefined ? undefined : JSON.stringify(body)
    if (json && json.length > 65_536) throw new Error('Request too large')
    // 首次请求等待本次就绪握手，不能把旧请求重放到重连后的新会话。
    const session = this.session.signal
    if (this.startPromise) await this.startPromise
    if (session.aborted || this.stopping || this.status !== 'ready') {
      throw new Error('Python backend is not ready: ' + (this.latestError || this.status))
    }
    const login = method === 'POST' && apiPath === '/api/accounts/login'
    const logout = method === 'POST' && apiPath === '/api/accounts/logout'
    if (login) {
      if (this.account) throw new Error('Logout required before changing account')
      // 登录页没有 WS。提交口令前再次确认当前端口仍然属于同一项目、协议和账号模式。
      const identity = this.identity.signal
      if (!await this.recheck() || !this.accounts || session.aborted || identity.aborted) {
        throw new Error('Account login unavailable')
      }
    }
    const headers = this.headers()
    // 注销时先清理本地会话。旧 WS 的关闭通知不会反向打断注销请求或影响新账号。
    if (logout) this.setAccount(null)
    const signal = AbortSignal.any([session, this.identity.signal, AbortSignal.timeout(15_000)])
    if (json !== undefined) headers['content-type'] = 'application/json'
    const identity = this.identity.signal
    let response: Response
    try {
      response = await fetch(this.endpoint + apiPath, {
        method, signal, redirect: 'error', headers, body: json,
      })
    } catch (error) {
      if (login && !session.aborted && !identity.aborted) this.disconnect(error)
      throw error
    }
    const result = await response.json().catch(() => undefined)
    const fields = result && typeof result === 'object' ? result as Record<string, unknown> : {}
    // 即使重连恰好发生在解析响应期间，也不能把旧会话结果交给新页面。
    signal.throwIfAborted()
    if (!response.ok) {
      if (response.status === 401 && fields.detail === 'LOGIN_REQUIRED') this.setAccount(null)
      // 不向界面转发校验回显中的口令或用户输入，仅保留业务错误码。
      const code = typeof fields.detail === 'string' && /^[A-Z_]{1,64}$/.test(fields.detail) ? fields.detail : 'FAILED'
      throw new Error('Python API ' + response.status + ': ' + code)
    }
    if (login) {
      if (!this.accounts || typeof fields.username !== 'string' || !fields.username ||
          typeof fields.token !== 'string' || !fields.token ||
          !Array.isArray(fields.permissions) || !fields.permissions.every(p => typeof p === 'string')) {
        throw new Error('Invalid login response')
      }
      this.setAccount(fields.username, fields.token, fields.permissions)
      return { username: fields.username, permissions: fields.permissions.slice() }
    }
    if (result === undefined && response.status !== 204) throw new Error('Invalid Python JSON response')
    return result
  }

  stop(): Promise<void> {
    // 退出和重连同时到达时，所有调用方等待同一轮子进程清理。
    if (this.stopPromise) return this.stopPromise
    this.startPromise = null
    this.stopPromise = Promise.resolve().then(() => this.stopBackend()).finally(() => {
      this.stopPromise = null
    })
    this.session.abort()
    return this.stopPromise
  }

  private async stopBackend(): Promise<void> {
    this.change('stopping')
    this.expireAccount()
    const child = this.child
    try {
      if (child?.pid && !exited(child)) {
        // 优先请求授权的内部接口优雅关闭；超时后仅终止本进程创建的子进程。
        if (this.endpoint && this.controlToken) {
          try {
            const response = await fetch(this.endpoint + '/internal/shutdown', {
              method: 'POST', redirect: 'error',
              headers: { 'x-control-token': this.controlToken },
              signal: AbortSignal.timeout(1_500),
            })
            await response.body?.cancel()
          } catch (error) {
            console.warn('Graceful Python shutdown failed:', error)
          }
        }
        if (!(await waitForExit(child, 5_000))) {
          if (process.platform === 'win32' && child.pid) {
            const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
              windowsHide: true, stdio: 'ignore',
            })
            await waitForExit(killer, 2_000)
          } else {
            try {
              process.kill(-child.pid, 'SIGKILL')
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
            }
          }
          await waitForExit(child, 2_000)
        }
      }
    } finally {
      this.child = null
      this.endpoint = ''
      this.sessionToken = ''
      this.controlToken = ''
      this.removeReadyFile()
      this.change('offline')
    }
  }
}
