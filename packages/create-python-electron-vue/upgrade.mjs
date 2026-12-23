import fs from 'node:fs'
import path from 'node:path'
import { source, sourceRoot, manifest } from './source.mjs'
const { read, readProject } = await import(new URL('scripts/lib/project.mjs', source))
const { digest } = await import(new URL('scripts/lib/demo-preset.mjs', source))
const names = ['electron-python-runtime', 'python-desktop-runtime']
const index = 'framework.json'
const paths = file => names.some(name => file.startsWith('packages/' + name + '/'))

export function inventory(files) {
  const modules = {
    'electron-python-runtime': JSON.parse(files.get('packages/electron-python-runtime/package.json')).version,
    'python-desktop-runtime': files.get('packages/python-desktop-runtime/pyproject.toml').match(/^version = "([^"]+)"/m)[1],
  }
  const hashes = Object.fromEntries([...files].filter(([name]) => paths(name)).map(([name, text]) => [name, digest(text)]))
  return JSON.stringify({ schema: 1, modules, hashes }, null, 2) + '\n'
}

function checked(root, name) {
  const file = path.join(root, name)
  if (!fs.lstatSync(file).isDirectory()) throw new Error('目录异常 ' + name)
  return file
}

function checkLocal(target, state, selected) {
  const file = read(target, index)
  if (file !== state) throw new Error('运行时清单已变更。')
  const { hashes } = JSON.parse(state)
  for (const [name, expected] of Object.entries(hashes)) {
    if (!paths(name)) throw new Error('未知运行时路径')
    if (!selected.includes(name.split('/')[1])) continue
    if (digest(read(target, name)) !== expected) {
      throw new Error('本地运行时有修改，请先合并 ' + name)
    }
  }
  for (const name of selected) {
    const dir = checked(target, 'packages/' + name)
    function visit(relative) {
      for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
        const file = path.posix.join(relative, entry.name)
        if (entry.isDirectory() && ['__pycache__', '.pytest_cache', 'node_modules', '.venv'].includes(entry.name)) continue
        if (entry.isDirectory()) visit(file)
        else if (!Object.hasOwn(hashes, 'packages/' + name + '/' + file)) {
          throw new Error('运行时包含未登记文件 ' + file)
        }
      }
    }
    visit('')
  }
}

// 只更新两个完整包和对应清单，不向业务代码中套用补丁。
export function upgrade(target, apply = false, module) {
  const selected = module === undefined ? names : names.filter(name => name.split('-')[0] === module)
  if (!selected.length) throw new Error('--module 请选择 electron 或 python。')
  const included = file => paths(file) && selected.includes(file.split('/')[1])
  readProject(target)
  checked(target, 'packages')
  const state = read(target, index)
  const before = JSON.parse(state)
  if (before.schema !== 1) throw new Error('项目不支持本版本的升级协议。')
  const incoming = new Map(manifest.filter(paths).map(file => [file, read(sourceRoot, file)]))
  const after = JSON.parse(inventory(incoming))
  for (const name of names) {
    if (!selected.includes(name)) after.modules[name] = before.modules[name]
  }
  for (const file of incoming.keys()) {
    if (!included(file)) {
      incoming.delete(file)
      delete after.hashes[file]
    }
  }
  for (const [file, hash] of Object.entries(before.hashes)) {
    if (!included(file)) after.hashes[file] = hash
  }
  const next = JSON.stringify(after, null, 2) + '\n'
  for (const name of selected) {
    const a = before.modules[name], b = after.modules[name]
    if (!/^\d+\.\d+\.\d+$/.test(a) || a.split('.').slice(0,2).join('.') !== b.split('.').slice(0,2).join('.') ||
        Number(a.split('.')[2]) > Number(b.split('.')[2])) throw new Error('跨兼容版本或降级需手动迁移 ' + name)
    console.log(name, a, '→', b)
  }
  checkLocal(target, state, selected)
  const changed = [...new Set([...Object.keys(before.hashes), ...incoming.keys()])]
    .filter(file => before.hashes[file] !== after.hashes[file])
  if (!changed.length) return console.log('所选运行时已是当前版本。')
  console.log(changed.join('\n'))
  if (!apply) return console.log('仅预览。关闭项目后加 --yes 更新，原运行时会备份到项目旁。')
  const backup = fs.mkdtempSync(path.join(path.dirname(target), path.basename(target) + '-runtimes-'))
  console.log('原文件备份', backup)
  const staging = path.join(backup, 'incoming')
  const moved = []
  try {
    for (const [name, text] of incoming) {
      const file = path.join(staging, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text, { flag: 'wx' })
    }
    fs.writeFileSync(path.join(staging, index), next)
    checkLocal(target, state, selected)
    for (const name of [...selected.map(name => 'packages/' + name), index]) {
      const original = path.join(target, name)
      const saved = path.join(backup, name)
      const replacement = path.join(staging, name)
      fs.mkdirSync(path.dirname(saved), { recursive: true })
      fs.renameSync(original, saved)
      moved.push({ original, saved, replacement })
      fs.renameSync(replacement, original)
    }
  } catch (error) {
    for (const { original, saved, replacement } of moved.reverse()) {
      if (fs.existsSync(original)) fs.renameSync(original, replacement)
      fs.renameSync(saved, original)
    }
    throw error
  }
  console.log('运行时已更新。请在项目目录执行 pnpm install、pnpm run setup 和 pnpm check。')
}
