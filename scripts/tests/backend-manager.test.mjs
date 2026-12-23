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
  const source = fs.readFileSync(new URL('../../src/main/' + file, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } })
  return new Function('exports', 'require', ...globals, outputText)
}
const load = compile('backend-manager.ts', 'fetch', 'process')
const loadStream = compile('event-stream.ts', 'setTimeout', 'clearTimeout')
const require = createRequire(import.meta.url)

function fixture(t, fetch, packaged = false) {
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
    if (name === 'node:child_process') return { spawn() {
      assert.ok(packaged, 'Development must never spawn Python')
      return child
    } }
    return require(name)
  }, fetch, { resourcesPath: root, env: {}, pid: process.pid })
  const states = []
  return { manager: new exports.BackendManager(status => states.push(status)), child, states }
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
  health.resolve(new Response())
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
    if (++calls > 1) return new Response()
    handshake = signal
    return health.promise
  })
  const start = manager.start()
  const old = manager.request('POST', '/api/items')
  await manager.stop()
  assert.ok(handshake.aborted)
  await manager.start()
  health.resolve(new Response())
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
  assert.equal(manager.token, '')
  assert.doesNotMatch(manager.diagnostic, /private content/)
})

test('stop cancels in-flight HTTP and discards a response being read across reconnect', async t => {
  const reading = Promise.withResolvers()
  const payload = Promise.withResolvers()
  let oldSignal
  const { manager } = fixture(t, (url, { signal }) => {
    if (!url.endsWith('/api/version')) return new Response()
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

test('WebSocket retries an available endpoint, never a retired endpoint or replaced socket', () => {
  const sockets = []
  class Socket extends EventEmitter {
    constructor(url) {
      super()
      assert.equal(url, 'ws://127.0.0.1:8765/ws/events')
      sockets.push(this)
    }
    close() { this.emit('close') }
  }
  const timers = new Set()
  const exports = {}
  loadStream(exports, name => name === 'ws' ? Socket : require(name),
    (callback, ms) => {
      const timer = {
        ms,
        run() {
          timers.delete(timer)
          callback()
        },
      }
      timers.add(timer)
      return timer
    }, timer => timers.delete(timer))
  const endpoint = 'http://127.0.0.1:8765'
  const changes = []
  const backend = {
    baseUrl: endpoint,
    connected: () => changes.push('connected'),
    disconnected: () => changes.push('disconnected'),
  }
  const stream = new exports.EventStream(backend, assert.fail)
  stream.connect()
  stream.connect()
  assert.equal(sockets.length, 1)
  sockets[0].emit('close')
  assert.equal(timers.size, 1)
  const [timer] = timers
  assert.equal(timer.ms, 1000)
  timer.run()
  assert.equal(sockets.length, 2)
  sockets[0].emit('open')
  sockets[0].emit('close')
  sockets[1].emit('open')
  assert.deepEqual(changes, ['disconnected', 'connected'])

  backend.baseUrl = null
  sockets[1].emit('close')
  stream.connect()
  assert.equal(timers.size, 0)
  assert.equal(sockets.length, 2)
  backend.baseUrl = endpoint
  stream.connect()
  sockets[2].emit('close')
  backend.baseUrl = null
  const [late] = timers
  late.run()
  assert.equal(timers.size, 0)
  assert.equal(sockets.length, 3)
  backend.baseUrl = endpoint
  stream.connect()
  stream.stop()
  assert.equal(timers.size, 0)
})
