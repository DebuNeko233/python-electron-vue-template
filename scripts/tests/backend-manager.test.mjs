import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'

// 直接测试主进程源码。替换 Electron、子进程和网络，手动控制握手与退出的先后顺序。
function compile(file, ...globals) {
  const source = fs.readFileSync(new URL(file, import.meta.resolve('electron-python-runtime/main')), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } })
  return new Function('exports', 'require', ...globals, outputText)
}
const load = compile('backend-manager.ts', 'fetch', 'process')
const loadStream = compile('event-stream.ts', 'setTimeout', 'clearTimeout')
const require = createRequire(import.meta.url)

const healthData = { status: 'ready', version: '0.1.0', project: 'testing_backend', protocol: 1 }
const healthy = (patch = {}) => Response.json({ ...healthData, ...patch })

function fixture(t, fetch, packaged = false, runtime = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'backend-manager-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const app = { isPackaged: packaged, getPath: () => root }
  const child = Object.assign(new EventEmitter(), {
    pid: 123, stderr: new EventEmitter(), exitCode: null, signalCode: null,
  })
  const directory = path.join(root, 'backend', 'runtime')
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'python.exe'), '')
  fs.writeFileSync(path.join(root, 'backend/manifest.json'), '{"python":"runtime/python.exe"}')
  const exports = {}
  load(exports, name => {
    if (name === 'electron') return { app }
    if (name === 'node:child_process') return { spawn(_command, _args, options) {
      assert.ok(packaged, 'Development must never spawn Python')
      assert.equal(options.detached, runtime.platform !== 'win32')
      return child
    } }
    return require(name)
  }, fetch, { resourcesPath: root, env: {}, pid: process.pid, ...runtime })
  const states = []
  return { root, manager: new exports.BackendManager('testing_backend', state => states.push(state.status)), child, states }
}

test('startup gates requests after validation and coalesces concurrent start/stop', async t => {
  const health = Promise.withResolvers()
  const calls = []
  const { manager, states } = fixture(t, async url => {
    calls.push(new URL(url).pathname)
    return calls.length === 1 ? health.promise : Response.json({ ok: true })
  })
  const start = manager.start()
  assert.equal(manager.start(), start)
  const response = manager.request('POST', '/api/items', { message: 'early' })
  await assert.rejects(manager.request('POST', '/internal/shutdown'), /Invalid API/)
  await assert.rejects(manager.request('POST', '/api/items', 'x'.repeat(65536)), /too large/)
  assert.deepEqual(calls, ['/api/health'])
  health.resolve(healthy())
  assert.deepEqual(await response, { ok: true })
  const stopped = manager.stop()
  assert.equal(manager.stop(), stopped)
  await stopped
  assert.deepEqual(calls, ['/api/health', '/api/items'])
  assert.deepEqual(states, ['ready', 'stopping', 'offline'])
})

test('a late handshake cannot revive a stopped session or replay its POST after retry', async t => {
  const health = Promise.withResolvers()
  let calls = 0
  let handshake
  const { manager, states } = fixture(t, (_url, { signal }) => {
    if (++calls > 1) return healthy()
    handshake = signal
    return health.promise
  })
  const start = manager.start()
  const old = manager.request('POST', '/api/items')
  await manager.stop()
  assert.ok(handshake.aborted)
  await manager.start()
  health.resolve(healthy())
  await start
  await assert.rejects(old, /not ready/)
  assert.equal(calls, 2)
  assert.deepEqual(states, ['stopping', 'offline', 'ready'])
})

test('packaged startup failure preserves the exit code without exposing raw stderr', async t => {
  const { manager, child } = fixture(t, assert.fail, true)
  const start = manager.start()
  const early = manager.request('GET', '/api/health')
  child.stderr.emit('data', Buffer.from('ImportError: private content'))
  child.exitCode = 1
  child.emit('exit', 1, null)
  await Promise.all([start, early].map(pending => assert.rejects(pending, /0x1.*ImportError/)))
  assert.equal(manager.status, 'failed')
  assert.equal(manager.ownedPid, null)
  assert.equal(manager.headers()['x-session-token'], undefined)
  assert.doesNotMatch(manager.diagnostic, /private content/)
})

test('a blocked startup directory reports failure and permits another launch attempt', async t => {
  const { root, manager, child } = fixture(t, assert.fail, true)
  const startup = path.join(root, 'startup')
  fs.writeFileSync(startup, '')
  await assert.rejects(manager.start(), /Python startup failed/)
  assert.equal(manager.state.process, 'failed')
  assert.match(manager.diagnostic, /Python startup failed/)
  assert.equal(manager.ownedPid, null)
  fs.unlinkSync(startup)
  const next = manager.start()
  assert.equal(manager.ownedPid, child.pid)
  child.exitCode = 1
  child.emit('exit', 1, null)
  await assert.rejects(next, /Python exited/)
})

test('stop cancels in-flight HTTP and discards a response being read across reconnect', async t => {
  const reading = Promise.withResolvers()
  const payload = Promise.withResolvers()
  let oldSignal
  const { manager } = fixture(t, (url, { signal }) => {
    if (!url.endsWith('/api/version')) return healthy()
    if (oldSignal) return Response.json({ version: 'new' })
    oldSignal = signal
    return {
      ok: true,
      json() {
        reading.resolve()
        return payload.promise
      },
    }
  })
  await manager.start()
  const pending = manager.request('GET', '/api/version')
  await reading.promise
  assert.equal(oldSignal.aborted, false)
  await manager.stop()
  assert.equal(oldSignal.aborted, true)
  await manager.start()
  payload.resolve({ version: 'old' })
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(await manager.request('GET', '/api/version'), { version: 'new' })
})

test('only the expected project and protocol on port 8765 can receive requests', async t => {
  for (const response of [
    new Response('<html>wrong app</html>'), healthy({ status: 'offline' }), healthy({ version: null }),
    healthy({ protocol: 2 }), healthy({ project: 'other_backend' }),
  ]) {
    const { manager } = fixture(t, (_url, options) => {
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers['x-desktop-project'], 'testing_backend')
      return response
    })
    await manager.start()
    assert.equal(manager.status, 'offline')
    assert.equal(manager.canStream, false)
    await assert.rejects(manager.request('POST', '/api/items'), /not ready/)
  }
})

test('account bearer remains in Main and is cleared at expiration, logout and stop', async t => {
  const { manager } = fixture(t, (url, { headers }) => {
    if (url.endsWith('/health')) return healthy({ accounts: true })
    if (url.endsWith('/login')) return Response.json({ token: 'private', username: 'alice', permissions: ['desktop.logs'] })
    assert.equal(headers['x-user-token'], 'private')
    if (url.endsWith('/logout')) return Response.json({ ok: true })
    return Response.json({ detail: 'LOGIN_REQUIRED' }, { status: 401 })
  })
  await manager.start()
  for (const end of ['expire', 'logout', 'stop']) {
    assert.equal(manager.canStream, false)
    await assert.rejects(manager.requireDesktopGrant('desktop.logs'), /denied/)
    const result = await manager.request('POST', '/api/accounts/login', { username: 'alice' })
    assert.equal(manager.state.account, 'alice')
    assert.deepEqual(manager.state.permissions, ['desktop.logs'])

    await assert.rejects(manager.requireDesktopGrant('desktop.files'), /denied/)
    assert.equal(manager.canStream, true)
    assert.deepEqual(result, { username: 'alice', permissions: ['desktop.logs'] })
    assert.ok(!JSON.stringify(manager.state).includes('private'))
    if (end === 'expire') await assert.rejects(manager.request('GET', '/api/accounts/me'), /LOGIN_REQUIRED/)
    if (end === 'logout') await manager.request('POST', '/api/accounts/logout', {})
    if (end === 'stop') await manager.stop()
    assert.equal(manager.state.account, null)
    assert.equal(manager.headers()['x-user-token'], undefined)
  }
})

function network(manager) {
  const sockets = []
  class Socket extends EventEmitter {
    constructor(url) {
      super()
      assert.equal(url, 'ws://127.0.0.1:8765/ws/events')
      sockets.push(this)
    }
    terminate() { this.emit('close', 1006) }
    hello(project = manager.project) {
      this.emit('message', Buffer.from(JSON.stringify({
        event: 'system.connected', sequence: 1, data: { project, protocol: 1 },
      })), false)
    }
  }
  const timers = new Set()
  const exports = {}
  loadStream(exports, name => name === 'ws' ? Socket : require(name),
    (callback, ms) => {
      const timer = {
        ms, refresh() { return this },
        run() {
          timers.delete(timer)
          return callback()
        },
      }
      timers.add(timer)
      return timer
    }, timer => timers.delete(timer))
  const events = [], frames = []
  const stream = new exports.EventStream(manager, event => events.push(event), frame => frames.push(frame))
  return { stream, timers, events, frames, sockets }
}

test('desktop grants are rechecked after a file dialog and without WebSocket expiry notices', async t => {
  let permissions = ['desktop.files']
  const { manager } = fixture(t, url => {
    if (url.endsWith('/health')) return healthy({ accounts: true })
    if (url.endsWith('/login')) return Response.json({ username: 'alice', token: 'private', permissions })
    if (url.endsWith('/logout')) return Response.json({ ok: true })
    if (!permissions) return Response.json({ detail: 'LOGIN_REQUIRED' }, { status: 401 })
    return Response.json({ username: 'alice', permissions })
  })
  await manager.start()
  const login = () => manager.request('POST', '/api/accounts/login', {})
  await login()
  const scope = await manager.requireDesktopGrant('desktop.files')
  permissions = []
  await assert.rejects(manager.requireDesktopGrant('desktop.files', scope), /denied/)
  permissions = ['desktop.files']
  await manager.request('POST', '/api/accounts/logout', {})
  await login()
  await assert.rejects(manager.requireDesktopGrant('desktop.files', scope), { name: 'AbortError' })
  permissions = null
  await assert.rejects(manager.requireDesktopGrant('desktop.files'), /LOGIN_REQUIRED/)
  assert.equal(manager.state.account, null)
})

test('login rechecks project, protocol and account mode before sending a password', async t => {
  for (const changed of [{ project: 'other' }, { protocol: 2 }, { accounts: false }, null]) {
    const calls = []
    const { manager } = fixture(t, (url, options) => {
      calls.push([new URL(url).pathname, options.body])
      if (calls.length === 1) return healthy({ accounts: true })
      if (!changed) throw new Error('service disappeared')
      return healthy({ accounts: true, ...changed })
    })
    await manager.start()
    await assert.rejects(manager.request('POST', '/api/accounts/login', { password: 'private' }), /unavailable/)
    assert.deepEqual(calls, [['/api/health', undefined], ['/api/health', undefined]])
    assert.equal(manager.state.http, changed?.accounts === false ? 'ready' : 'offline')
    assert.equal(manager.state.accounts, changed?.accounts !== false)
  }
})

test('login transport failure makes retry available, even when the preflight succeeded', async t => {
  const { manager } = fixture(t, url => {
    if (url.endsWith('/health')) return healthy({ accounts: true })
    throw new Error('connection closed')
  })
  await manager.start()
  await assert.rejects(manager.request('POST', '/api/accounts/login', {}), /connection closed/)
  assert.equal(manager.state.http, 'offline')
  assert.ok(manager.diagnostic)
})

test('signed-out health checks detect outages and recovery without an unauthenticated socket', async t => {
  let service = 'accounts'
  const { manager } = fixture(t, () => {
    if (service === 'down') throw new Error('service offline')
    return healthy({ accounts: service === 'accounts' })
  })
  const { stream, sockets, timers } = network(manager)
  await manager.start()
  stream.connect()
  assert.equal(manager.state.websocket, 'offline')
  assert.equal(sockets.length, 0)
  service = 'down'
  await [...timers][0].run()
  assert.equal(manager.state.http, 'offline')
  assert.equal(sockets.length, 0)
  service = 'open'
  await [...timers][0].run()
  assert.equal(manager.state.http, 'ready')
  assert.equal(manager.state.accounts, false)
  assert.equal(sockets.length, 1)
  stream.stop()
})

test('WS identity and heartbeat are checked independently from HTTP, with revalidation on retry', async t => {
  let project = 'testing_backend'
  const { manager } = fixture(t, () => healthy({ project }))
  const { stream, timers, events, frames, sockets } = network(manager)
  await manager.start()
  stream.connect()
  stream.connect()
  assert.equal(sockets.length, 1)
  sockets[0].emit('open')
  assert.equal(manager.state.websocket, 'connecting')
  sockets[0].hello('old_project')
  assert.equal(events.length, 0)
  assert.equal(manager.state.websocket, 'reconnecting')
  assert.equal(manager.state.http, 'ready')
  const [first] = timers
  assert.equal(first.ms, 1000)
  await first.run()
  sockets[0].hello()
  sockets[1].hello()
  assert.equal(events.length, 1)
  assert.equal(manager.state.websocket, 'connected')
  const bytes = Buffer.from([0, 255, 42])
  sockets[1].emit('message', bytes, true)
  assert.deepEqual(frames, [new Uint8Array(bytes)])
  assert.equal(frames[0].buffer.byteLength, bytes.byteLength)
  const [watchdog] = timers
  assert.equal(watchdog.ms, 25000)
  watchdog.run()
  assert.equal(manager.state.websocket, 'reconnecting')
  project = 'other_backend'
  await [...timers][0].run()
  assert.equal(manager.state.http, 'offline')
  assert.equal(sockets.length, 2)
  project = 'testing_backend'
  await [...timers][0].run()
  assert.equal(sockets.length, 3)
  sockets[2].emit('message', bytes, true) // 未验证身份时不得转发二进制帧。
  assert.equal(frames.length, 1)
  await manager.stop()
  await [...timers][0].run()
  assert.equal(sockets.length, 3)
  stream.stop()
  assert.equal(timers.size, 0)
})

test('window privileges are bound to the registered main frame and slow binary readers stay bounded', () => {
  class Window extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: {}, setWindowOpenHandler() {}, send(...args) { this.sent.push(args) }, sent: [],
    })
    loadURL(url) { this.url = url; return Promise.resolve() }
    isMinimized() { return false }
    isDestroyed() { return false }
    focus() {}
    destroy() { this.emit('closed') }
  }
  const exports = {}
  compile('windows.ts')(exports, name => name === 'electron' ? { BrowserWindow: Window } : require(name))
  const registry = new exports.DesktopWindows({
    renderer: path.resolve('out/renderer/index.html'),
    windows: { main: { permissions: ['request', 'binary'] }, settings: { permissions: ['openLogs'] } },
  })
  const main = registry.open('main')
  const child = registry.open('settings')
  assert.equal(child, registry.open('settings'))
  assert.match(child.url, /#settings$/)
  assert.throws(() => registry.open('constructor'), /Unknown/)
  const sender = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame })
  assert.equal(registry.authorize(sender(child), 'openLogs'), child)
  assert.throws(() => registry.authorize(sender(child), 'request'), /Unauthorized/)
  assert.throws(() => registry.authorize({ ...sender(main), senderFrame: {} }), /Unauthorized/)
  registry.watchBinary(sender(main), true)
  registry.watchBinary(sender(child), true)
  for (let i = 1; i <= 100; i++) registry.publishBinary(new Uint8Array([i]))
  assert.equal(main.webContents.sent.length, 1)
  assert.equal(child.webContents.sent.length, 0)
  registry.ack(sender(main), 1)
  assert.deepEqual(main.webContents.sent[1], ['backend:binary', 2, new Uint8Array([100]), 98])
  registry.publishBinary(new Uint8Array([200]))
  registry.publishState({ websocket: 'reconnecting' }, false)
  registry.ack(sender(main), 2)
  assert.equal(main.webContents.sent.filter(([topic]) => topic === 'backend:binary').length, 2)
  main.destroy()
  assert.throws(() => registry.authorize(sender(child)), /Unauthorized/)
})

test('POSIX forced shutdown targets only the owned Python process group', async t => {
  const signals = []
  const runtime = { platform: 'linux', kill(pid, signal) {
    signals.push([pid, signal])
    child.signalCode = signal
    child.emit('exit', null, signal)
  } }
  const { child, manager } = fixture(t, assert.fail, true, runtime)
  const starting = manager.start()
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (callback, ms, ...args) =>
    timer(callback, ms === 5_000 ? 1 : ms, ...args))
  await manager.stop()
  await starting
  assert.deepEqual(signals, [[-child.pid, 'SIGKILL']])
})
