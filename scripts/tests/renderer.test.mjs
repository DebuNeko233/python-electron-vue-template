import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { ref, shallowRef } from 'vue'

// 使用真实的 Vue ref，手动调度组件生命周期、IPC 回包和浏览器绘制时机。
function fixture(name, backend, page = {}) {
  const source = fs.readFileSync(new URL('../../src/renderer/src/composables/' + name + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } })
  const mount = []
  const unmount = []
  const frames = new Map()
  let nextFrame = 0
  const vue = { ref, shallowRef, onMounted: fn => mount.push(fn), onUnmounted: fn => unmount.push(fn) }
  const api = {}
  const load = new Function('exports', 'require', 'window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', outputText)
  load(api, module => {
    assert.equal(module, 'vue')
    return vue
  }, { desktop: { backend }, ...page }, page.document, callback => {
    const id = nextFrame++
    frames.set(id, callback)
    return id
  }, id => frames.delete(id))

  return {
    api, frames,
    mount: () => Promise.all(mount.map(fn => fn())),
    unmount: () => unmount.forEach(fn => fn()),
    paint() {
      const batch = [...frames.values()]
      frames.clear()
      batch.forEach(fn => fn())
    },
  }
}

test('live status supersedes late initial snapshots and diagnostic replies', async () => {
  const initial = Promise.withResolvers()
  const message = Promise.withResolvers()
  let notify
  const view = fixture('useBackendConnection', {
    onState(listener) {
      notify = listener
      return () => { notify = undefined }
    },
    state: () => initial.promise,
    diagnostics: () => message.promise,
  })
  const { state, diagnostic, verified } = view.api.useBackendConnection()
  const mounted = view.mount()
  await notify({ status: 'ready', http: 'ready', websocket: 'connected' })
  initial.resolve({ status: 'starting', http: 'checking' })
  await mounted
  assert.equal(state.value.status, 'ready')

  assert.equal(verified.value, true)
  const oldFailure = notify({ status: 'failed', http: 'offline' })
  assert.equal(state.value.status, 'failed')
  await notify({ status: 'ready', http: 'ready', websocket: 'connected' })
  message.resolve('stale')
  await oldFailure
  assert.equal(state.value.status, 'ready')
  assert.equal(diagnostic.value, '')
  view.unmount()
  assert.equal(notify, undefined)
})

test('retry coalesces clicks and a newer failure keeps its own diagnostic', async () => {
  const pending = Promise.withResolvers()
  let calls = 0
  let notify
  const view = fixture('useBackendConnection', {
    onState(listener) { notify = listener },
    state: async () => ({ status: 'offline', http: 'offline' }),
    diagnostics: async () => 'service unavailable',
    retry() {
      calls++
      return pending.promise
    },
  })
  const state = view.api.useBackendConnection()
  await view.mount()
  assert.equal(state.diagnostic.value, 'service unavailable')
  const retries = [state.retry(), state.retry()]
  assert.equal(state.retrying.value, true)
  assert.equal(calls, 1)
  await notify({ status: 'failed', http: 'offline' })
  pending.reject(new Error('stale'))
  await Promise.all(retries)
  assert.equal(state.retrying.value, false)
  assert.equal(state.diagnostic.value, 'service unavailable')
  view.unmount()
})

test('business events arrive immediately, history renders once per frame and resets on reconnect', async () => {
  const listeners = new Set()
  const view = fixture('useBackendEvents', {
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
  const publish = (sequence, event = 'progress') => {
    for (const listener of listeners) listener({ sequence, event, data: {} })
  }
  const received = []
  view.api.useBackendEvent(message => received.push(message.sequence))
  const { events } = view.api.useBackendEvents()
  await view.mount()
  const batch = Array.from({ length: 100 }, (_, i) => i + 1)
  batch.forEach(sequence => publish(sequence))
  assert.deepEqual(received, batch)
  assert.equal(view.frames.size, 1)
  assert.deepEqual(events.value, [])
  view.paint()
  assert.deepEqual(events.value.map(item => item.sequence), batch.slice(-12).reverse())

  publish(101)
  publish(1, 'system.connected')
  assert.equal(events.value[0].sequence, 100)
  view.paint()
  assert.deepEqual(events.value.map(item => item.event), ['system.connected'])
  publish(2)
  view.unmount()
  assert.equal(listeners.size, 0)
  assert.equal(view.frames.size, 0)
})

test('connection exposes independent channels and gates the business UI until identity verification', async () => {
  let notify
  const view = fixture('useBackendConnection', {
    onState(listener) { notify = listener },
    state: async () => ({ status: 'starting', http: 'checking', websocket: 'offline' }),
    diagnostics: async () => 'wrong project',
  })
  const { verified, state, diagnostic } = view.api.useBackendConnection()
  await view.mount()
  await notify({ status: 'offline', http: 'offline', websocket: 'offline' })
  assert.equal(diagnostic.value, 'wrong project')
  assert.equal(verified.value, false)
  const ready = { status: 'ready', process: 'running', http: 'ready', websocket: 'connected', accounts: true, account: 'guest' }
  await notify(ready)
  assert.equal(verified.value, true)
  await notify({ ...ready, websocket: 'reconnecting' })
  assert.equal(state.value.http, 'ready')
  assert.equal(state.value.websocket, 'reconnecting')
  assert.equal(state.value.account, 'guest')
  await notify({ ...ready, account: null, websocket: 'offline' })
  assert.equal(state.value.account, null)
  view.unmount()
})

test('binary listener forwards bytes and skipped count independently of the event log and unsubscribes', async () => {
  let callback
  const view = fixture('useBackendEvents', {
    onBinary(listener) { callback = listener; return () => { callback = undefined } },
  })
  const data = new Uint8Array([0, 201, 255])
  let result
  view.api.useBinaryFrame((frame, skipped) => { result = { frame, skipped } })
  await view.mount()
  callback(data, 3)
  assert.equal(result.frame, data)
  assert.equal(result.skipped, 3)
  assert.equal(view.frames.size, 0)
  view.unmount()
  assert.equal(callback, undefined)
})

test('preferences persist per project, track changes across windows and ignore invalid values', () => {
  let listener
  const values = new Map([['orbit.ui.v1.theme', 'invalid']])
  const root = { dataset: {} }
  const page = {
    document: { documentElement: root },
    addEventListener(_, handle) { listener = handle },
    removeEventListener(_, handle) { if (handle === listener) listener = undefined },
    localStorage: {
      getItem(key) { return values.get(key) ?? null },
      setItem(key, value) { values.set(key, value) },
    },
  }
  const { api } = fixture('usePreferences', {}, page)
  const dispose = api.installPreferences('orbit')
  assert.equal(root.dataset.theme, 'system')
  assert.equal(api.t('settings'), '设置')
  api.setTheme('dark')
  api.setLanguage('en')
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(root.lang, 'en')
  assert.equal(api.t('settings'), 'Settings')
  assert.equal(values.get('orbit.ui.v1.theme'), 'dark')
  values.set('orbit.ui.v1.theme', 'light')
  listener({ key: 'orbit.ui.v1.theme' })
  assert.equal(root.dataset.theme, 'light')
  dispose()
  assert.equal(listener, undefined)

  const next = fixture('usePreferences', {}, page).api
  next.installPreferences('orbit')()
  assert.equal(next.language.value, 'en')
  assert.equal(next.theme.value, 'light')
  next.installPreferences('other')()
  assert.equal(next.language.value, 'zh-CN')
  assert.equal(next.theme.value, 'system')
})

test('storage failure allows temporary local preference changes', () => {
  const page = {
    document: { documentElement: { dataset: {} } },
    localStorage: {
      getItem() { throw new Error('disabled') },
      setItem() { throw new Error('disabled') },
    },
    addEventListener() {},
    removeEventListener() {},
  }
  const { api } = fixture('usePreferences', {}, page)
  const dispose = api.installPreferences('orbit')
  api.setLanguage('en')
  api.setTheme('dark')
  assert.equal(api.t('settings'), 'Settings')
  assert.equal(api.theme.value, 'dark')
  assert.equal(api.persistent.value, false)
  dispose()
})

test('desktop actions follow HTTP verification, login and per-operation grants', () => {
  const { allowsDesktop } = fixture('../services/desktop', {}).api
  const state = { http: 'ready', accounts: false, account: null, permissions: [] }
  assert.equal(allowsDesktop(state, 'desktop.files'), true)
  assert.equal(allowsDesktop({ ...state, http: 'checking' }, 'desktop.logs'), false)
  const limited = { ...state, accounts: true, permissions: ['desktop.logs'] }
  assert.equal(allowsDesktop(limited, 'desktop.logs'), false)
  const user = { ...limited, account: 'alice' }
  assert.equal(allowsDesktop(user, 'desktop.logs'), true)
  assert.equal(allowsDesktop(user, 'desktop.files'), false)
  assert.equal(allowsDesktop({ ...user, http: 'offline' }, 'desktop.logs'), false)
})
