/** 创建工具可从 GitHub 直接运行，在安装项目依赖前仅使用 Node 标准库。 */
import { on } from 'node:events'
import { createInterface, emitKeypressEvents } from 'node:readline'
import { PassThrough } from 'node:stream'

export const BACK = Symbol('back')
export class Cancelled extends Error {
  constructor() { super('操作已取消。') }
}

// 菜单每个选项只占一行，预留最后一列，避免中文或长路径换行后光标错位。
function fit(text, width) {
  let result = ''
  for (const ch of text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')) {
    width -= ch.codePointAt(0) >= 0x2e80 ? 2 : 1
    if (width < 1) return result + '…'
    result += ch
  }
  return result
}

function selection(items, values) {
  const chosen = new Set(values)
  for (const value of chosen) {
    for (const needed of items.find(item => item.value === value)?.requires ?? []) chosen.add(needed)
  }
  return items.filter(item => chosen.has(item.value)).map(item => item.value)
}

export function createPrompt({ input = process.stdin, output = process.stdout } = {}) {
  const raw = !!(input.isTTY && output.isTTY && input.setRawMode && process.env.TERM !== 'dumb')
  const wasRaw = input.isRaw
  const color = raw && !('NO_COLOR' in process.env)
  const paint = (code, text) => color ? '\x1b[' + code + 'm' + text + '\x1b[0m' : text
  const write = text => output.write(text)
  const line = text => write(text + '\n')
  const keyboard = raw ? new PassThrough() : createInterface({ input, terminal: false })
  if (raw) {
    input.setRawMode(true)
    emitKeypressEvents(keyboard, { escapeCodeTimeout: 80 })
  }
  // 同一批按键可以包含多次回车，整个向导共享一个迭代器，不丢弃后续输入。
  const events = on(keyboard, raw ? 'keypress' : 'line', { close: ['end', 'close'] })
  if (raw) {
    // 将粘贴作为一段文本，避免粘贴的换行误确认后面的菜单。
    write('\x1b[?2004h')
    input.pipe(keyboard)
  }
  let closed = false

  function close() {
    if (closed) return
    closed = true
    events.return()
    if (raw) {
      input.unpipe(keyboard)
      keyboard.destroy()
      input.setRawMode(Boolean(wasRaw))
      input.pause()
      write('\x1b[?2004l\x1b[?25h')
    } else {
      keyboard.close()
      process.off('SIGINT', close)
    }
  }
  if (!raw) process.on('SIGINT', close)

  let pasting = false
  async function next() {
    const { value, done } = await events.next()
    if (done) throw new Cancelled()
    const [char, key] = value
    if ((key?.ctrl && ['c', 'd'].includes(key.name)) || char === '\x03') throw new Cancelled()
    if (key?.name === 'paste-start') pasting = true
    if (key?.name === 'paste-end') pasting = false
    if (key?.name === 'escape' || (!raw && (char === '/back' || char === '\x1b'))) return BACK
    return raw ? key : char.trim()
  }

  async function readLine() {
    if (!raw) {
      write('  > ')
      return next()
    }
    // 编辑、宽字符光标和退格交给 readline。单独转交按键以便 Esc 与菜单行为一致。
    const editor = createInterface({ input: new PassThrough(), output, terminal: true, prompt: '  › ', historySize: 0 })
    try {
      editor.prompt()
      while (true) {
        const key = await next()
        if (key === BACK) return BACK
        if (key.name === 'return' || key.name === 'enter') {
          if (!pasting) return editor.line.trim()
          editor.write(' ')
        } else if (['left', 'right', 'home', 'end', 'backspace', 'delete'].includes(key.name)
          || (key.ctrl && ['a', 'e', 'k', 'u', 'w'].includes(key.name))) {
          editor.write(undefined, key)
        } else if (!key.ctrl && !key.meta && !/[\x00-\x1f\x7f-\x9f]/.test(key.sequence)) {
          editor.write(key.sequence)
        }
      }
    } finally {
      editor.close()
      line('')
    }
  }

  function heading(title, hint) {
    line(paint('1;36', '◆ ' + title))
    if (hint) line(paint(2, '  ' + hint))
  }

  async function text({ title, initial = '', hint, validate }) {
    heading(title, hint)
    const back = raw ? 'Esc 返回' : '/back 返回'
    line(paint(2, '  ' + (String(initial) ? '回车使用 ' + initial + '  ·  ' : '') + back))
    while (true) {
      const answer = await readLine()
      if (answer === BACK) return BACK
      const value = answer || String(initial)
      try {
        validate?.(value)
        return value
      } catch (error) {
        line(paint(33, '  ' + error.message))
      }
    }
  }

  async function numbered(items, selected, multi) {
    const defaults = []
    items.forEach(({ value, label, hint }, i) => {
      if (selected.includes(value)) defaults.push(i + 1)
      line('  ' + (i + 1) + '. ' + label + (hint ? '  ' + hint : ''))
    })
    line('  ' + (multi ? '编号用逗号分开，0 清空' : '输入编号') +
      '  ·  回车保留 [' + (defaults.join(',') || '无') + ']  ·  /back 返回')
    while (true) {
      const answer = await readLine()
      if (answer === BACK) return BACK
      if (!answer) return multi ? selected : selected[0]
      if (multi && answer === '0') return []
      const choices = answer.split(/[,，\s]+/).map(n => items[Number(n) - 1])
      if (choices.every(Boolean) && (multi || choices.length === 1)) {
        return multi ? selection(items, choices.map(item => item.value)) : choices[0].value
      }
      line('  请输入列表中的编号。')
    }
  }

  async function menu({ title, items, initial, hint }, multi) {
    let index = multi ? 0 : Math.max(0, items.findIndex(item => item.value === initial))
    let chosen = multi ? selection(items, initial ?? []) : [items[index].value]
    heading(title, hint)
    if (!raw) return numbered(items, chosen, multi)
    const keys = '↑↓ 移动  ' + (multi ? '空格 选择  ' : '') + '回车 确认  Esc 返回'
    const requiredBy = value => items.find(item => chosen.includes(item.value) && item.requires?.includes(value))
    const erase = '\r\x1b[' + items.length + 'A\x1b[J'
    let note = ''
    write('\x1b[?25l')
    try {
      while (true) {
        const width = (output.columns || 80) - 1
        const rows = items.map(({ value, label, hint }, i) => {
          const marker = multi ? (chosen.includes(value) ? '[x] ' : '[ ] ') : ''
          const lock = multi && requiredBy(value)
          const details = lock ? '随「' + lock.label + '」启用，已锁定' : hint
          const row = (index === i ? '› ' : '  ') + marker + label + (details ? '  ' + details : '')
          return paint(index === i ? '1;36' : 0, fit(row, width))
        })
        write(rows.join('\n') + '\n' + paint(note ? 33 : 2, fit('  ' + (note || keys), width)))
        let key
        do { key = await next() } while (pasting)
        write(erase)
        note = ''
        if (key === BACK) return BACK
        if (key.name === 'return' || key.name === 'enter') {
          const selected = multi ? items.filter(item => chosen.includes(item.value)) : [items[index]]
          line('  ' + paint(32, '✓ ') + (selected.map(item => item.label).join('、') || '未选择'))
          return multi ? chosen : items[index].value
        }
        if (key.name === 'up') index = (index + items.length - 1) % items.length
        if (key.name === 'down') index = (index + 1) % items.length
        if (key.name === 'space' && multi) {
          const { value } = items[index]
          const lock = requiredBy(value)
          if (lock) note = '请先取消「' + lock.label + '」'
          else if (chosen.includes(value)) chosen = chosen.filter(item => item !== value)
          else chosen = selection(items, [...chosen, value])
        }
      }
    } finally {
      write('\x1b[?25h')
    }
  }

  return { text, select: options => menu(options, false), multi: options => menu(options, true), close }
}
