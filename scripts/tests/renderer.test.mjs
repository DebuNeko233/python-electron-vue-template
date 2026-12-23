import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { ref, shallowRef } from 'vue'

// 使用真实的 Vue ref，手动调度组件生命周期、IPC 回包和浏览器绘制时机。
function fixture(name, backend) {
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
  const load = new Function('exports', 'require', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', outputText)
  load(api, module => {
    assert.equal(module, 'vue')
    return vue
  }, { desktop: { backend } }, callback => {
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
    onStatus(listener) {
      notify = listener
      return () => { notify = undefined }
    },
    status: () => initial.promise,
    diagnostics: () => message.promise,
  })
  const { status, diagnostic } = view.api.useBackendConnection()
  const mounted = view.mount()
  await notify('ready')
  initial.resolve('starting')
  await mounted
  assert.equal(status.value, 'ready')

  const oldFailure = notify('failed')
  assert.equal(status.value, 'failed')
  await notify('ready')
  message.resolve('stale')
  await oldFailure
  assert.equal(status.value, 'ready')
  assert.equal(diagnostic.value, '')
  view.unmount()
  assert.equal(notify, undefined)
})

test('retry coalesces clicks and a newer failure keeps its own diagnostic', async () => {
  const pending = Promise.withResolvers()
  let calls = 0
  let notify
  const view = fixture('useBackendConnection', {
    onStatus(listener) { notify = listener },
    status: async () => 'offline',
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
  await notify('failed')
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
