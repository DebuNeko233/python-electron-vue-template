import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createPrompt, BACK, Cancelled } from '../lib/prompt.mjs'

function fixture(t, term = 'xterm') {
  const { TERM, NO_COLOR } = process.env
  process.env.TERM = term
  process.env.NO_COLOR = '1'
  const input = new PassThrough()
  const output = new PassThrough()
  input.isTTY = output.isTTY = true
  input.setRawMode = value => { input.isRaw = value }
  output.columns = 80
  const prompt = createPrompt({ input, output })
  t.after(() => {
    prompt.close()
    for (const [name, value] of Object.entries({ TERM, NO_COLOR })) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  return { prompt, input, log: () => output.read().toString() }
}

const options = {
  title: '可选功能',
  items: [
    { value: 'sqlite', label: '数据库' },
    { value: 'accounts', label: '账号', requires: ['sqlite'] },
    { value: 'crash', label: '本地崩溃报告' },
  ],
}

test('arrow navigation, locked dependencies and cleanup work without color', async t => {
  const { input, prompt, log } = fixture(t)
  assert.equal(input.isRaw, true)
  input.write('\x1b[B\r\x1b[B \x1b[A \r')
  assert.equal(await prompt.select(options), 'accounts')
  assert.deepEqual(await prompt.multi(options), ['sqlite', 'accounts'])
  prompt.close()
  assert.equal(input.isRaw, false)
  const transcript = log()
  assert.match(transcript, /请先取消「账号」/)
  assert.doesNotMatch(transcript, /\x1b\[[\d;]+m/)
  assert.ok(transcript.endsWith('\x1b[?25h'))
})

test('preselected options can be cleared after dependent items are off', async t => {
  const { input, prompt } = fixture(t)
  input.write('\x1b[B \x1b[A \x1b[A \r')
  assert.deepEqual(await prompt.multi({ ...options, initial: ['accounts', 'crash'] }), [])
})

test('text handles numeric defaults, Chinese input, editing and validation retries', async t => {
  const { input, prompt, log } = fixture(t)
  input.write('\r?\r星湖\x7f河工\x1b[D应\x1b[C具\r')
  assert.equal(await prompt.text({ title: '宽度', initial: 1200 }), '1200')
  const value = await prompt.text({
    title: '名称', validate: name => { if (name.includes('?')) throw new Error('不支持问号') },
  })
  assert.equal(value, '星河应工具')
  assert.match(log(), /不支持问号/)
})

test('Esc returns to the wizard, Ctrl+C and EOF cancel', async t => {
  const { input, prompt } = fixture(t)
  input.write('\x1b')
  assert.equal(await prompt.select(options), BACK)
  input.write('\x1b')
  assert.equal(await prompt.text({ title: '目录' }), BACK)
  input.write('\x03')
  await assert.rejects(prompt.multi(options), Cancelled)
  input.end()
  await assert.rejects(prompt.text({ title: '目录' }), Cancelled)
})

test('basic terminals can enter numbered choices and go back without escape codes', async t => {
  const { input, prompt, log } = fixture(t, 'dumb')
  input.end('9\n2\n2，3\n0\n/back\n')
  assert.equal(await prompt.select(options), 'accounts')
  assert.deepEqual(await prompt.multi(options), ['sqlite', 'accounts', 'crash'])
  assert.deepEqual(await prompt.multi({ ...options, initial: ['accounts'] }), [])
  assert.equal(await prompt.text({ title: '目录' }), BACK)
  assert.doesNotMatch(log(), /\x1b/)
})

test('a multiline paste cannot advance the wizard or submit a menu', async t => {
  const { input, prompt } = fixture(t)
  input.write('\x1b[200~星河\n工具\x1b[201~\r\x1b[200~ \n\x1b[201~\r')
  assert.equal(await prompt.text({ title: '显示名' }), '星河 工具')
  assert.deepEqual(await prompt.multi(options), [])
})
