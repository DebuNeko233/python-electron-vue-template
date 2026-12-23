import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

function fixture(available = true) {
  const calls = []
  const updater = {
    on() {},
    setFeedURL(value) { calls.push(value.url) },
    async checkForUpdates() { return { isUpdateAvailable: available, updateInfo: { version: '1.3.0' } } },
    async downloadUpdate() { calls.push('download') },
  }
  const source = fs.readFileSync(new URL(import.meta.resolve('electron-python-runtime/update')), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } })
  const require = createRequire(import.meta.url)
  const api = {}
  const app = { isPackaged: false, quit: () => calls.push('quit') }
  new Function('exports', 'require', compiled.outputText)(api, id => id === 'electron' ? { app } : require(id))
  return { ...api, updater, calls }
}

const feed = 'https://example.org/releases/'
test('update installation requires a trusted feed, a new version and user consent', async () => {
  const { updater, calls, checkUpdate, initUpdater } = fixture()
  await initUpdater({ enabled: false, feedURL: '' })
  for (const url of ['file:///local', 'http://host', 'https://x@y', feed + '?secret=1', feed + '#part']) {
    await assert.rejects(checkUpdate(updater, url, async () => true), /HTTPS/)
  }
  assert.deepEqual(calls, [])
  const current = fixture(false)
  await current.checkUpdate(current.updater, feed, () => assert.fail('already up-to-date'))
  assert.deepEqual(current.calls, [feed])
  await checkUpdate(updater, feed, async () => false)
  assert.deepEqual(calls, [feed])
  assert.equal(updater.autoInstallOnAppQuit, false)
  await checkUpdate(updater, feed, async version => version === '1.3.0')
  assert.deepEqual(calls, [feed, feed, 'download', 'quit'])
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.allowDowngrade, false)
  assert.equal(updater.autoInstallOnAppQuit, true)
})

test('a failed download keeps the app open', async () => {
  const { updater, calls, checkUpdate } = fixture()
  updater.downloadUpdate = async () => { throw new Error('interrupted') }
  await assert.rejects(checkUpdate(updater, feed, async () => true), /interrupted/)
  assert.deepEqual(calls, [feed])
})
