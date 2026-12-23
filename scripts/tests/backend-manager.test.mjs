import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'

// 直接测试主进程源码。替换 Electron、子进程和网络，手动控制握手与退出的先后顺序。
const source = fs.readFileSync(new URL('../../src/main/backend-manager.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
} })
const load = new Function('exports', 'require', 'fetch', 'process', outputText)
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
  const response = manager.request('POST', '/api/echo', { message: 'early' })
  await assert.rejects(manager.request('POST', '/internal/shutdown'), /Invalid API/)
  await assert.rejects(manager.request('POST', '/api/echo', 'x'.repeat(65536)), /too large/)
  assert.deepEqual(calls, ['/api/health'])
  health.resolve(new Response())
  assert.deepEqual(await response, { ok: true })
  const stopped = manager.stop()
  assert.equal(manager.stop(), stopped)
  await stopped
  assert.deepEqual(calls, ['/api/health', '/api/echo'])
  assert.deepEqual(states, ['ready', 'stopping', 'offline'])
})

test('a late handshake cannot revive a stopped session or replay its POST after retry', async t => {
  const health = Promise.withResolvers()
  let calls = 0
  const { manager, states } = fixture(t, () => ++calls === 1 ? health.promise : new Response())
  const start = manager.start()
  const old = manager.request('POST', '/api/tasks/demo')
  await manager.stop()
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
