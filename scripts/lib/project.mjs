/** 只读取清单内的模板文件。配置已有项目时绝不对业务源码执行全局替换。 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFeatures, writeFeatures, switchesFile } from './project-features.mjs'
import { parseRuntimeVersion } from './runtime-version.mjs'

const appFile = 'src/shared/app-config.json'
const builderFile = 'electron-builder.yml'
const pinFile = 'backend/.python-version'
const metadata = ['package.json', appFile, builderFile, pinFile, 'backend/pyproject.toml']
const json = value => JSON.stringify(value, null, 2) + '\n'
export const windowsDevice = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

export function validate(config) {
  const { name, backend, product, version, python, width, height } = config
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) || name.length > 64 ||
      windowsDevice.test(name)) {
    throw new Error('项目名请使用小写英文开头的短横线名称，例如 my-app。')
  }
  if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*_backend$/.test(backend) || backend.length > 80) {
    throw new Error('Python 模块名必须为小写标识符并以 _backend 结尾。')
  }
  // 显示名同时用作 Windows EXE 文件名，限制字符也避免插入构建器变量。
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,63}$/u.test(product) ||
      /[ .]$|\.exe$/i.test(product) || windowsDevice.test(product)) {
    throw new Error('显示名须适合作为 Windows 文件名，例如 星河工具 或 My App。')
  }
  const id = config['app-id']
  if (!/^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9-]*)+$/.test(id) || id.length > 128) {
    throw new Error('应用 ID 请使用反向域名格式，例如 com.example.myapp。')
  }
  if (!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version) ||
      version.split('.').some(part => Number(part) > 65535)) {
    throw new Error('应用版本须为三个整数，例如 1.0.0。')
  }
  try { parseRuntimeVersion(python) }
  catch { throw new Error('Python 版本应为 3.10 到 3.15，可指定补丁版本，例如 3.12.9。') }
  for (const [value, min] of [[width, 800], [height, 600]]) {
    if (!/^\d{3,4}$/.test(String(value)) || Number(value) < min || Number(value) > 8192) {
      throw new Error('窗口宽度范围 800–8192，高度范围 600–8192。')
    }
  }
  return { ...config, width: Number(width), height: Number(height) }
}

export function read(root, relative) {
  let file = root
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..' || /[\\:]/.test(part)) throw new Error('非法模板路径')
    file = path.join(file, part)
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('不处理符号链接 ' + relative)
  }
  return fs.readFileSync(file, 'utf8')
}

function field(text, re, key) {
  const matches = [...text.matchAll(re)]
  if (matches.length !== 1) throw new Error('无法唯一定位配置项 ' + key)
  return matches[0][1]
}

export function readProject(root) {
  const files = new Map(metadata.map(file => [file, read(root, file)]))
  const pkg = JSON.parse(files.get('package.json'))
  const app = JSON.parse(files.get(appFile))
  const builder = files.get(builderFile)
  const product = JSON.parse(field(builder, /^productName: (".*")$/gm, 'productName'))
  if (app.productName !== product || pkg.scripts?.configure !== 'node scripts/project.mjs configure') {
    throw new Error('未识别的项目或产品名不一致，请检查 app-config.json 与 electron-builder.yml。')
  }
  const config = {
    name: pkg.name, version: pkg.version, product, width: app.width, height: app.height,
    'app-id': field(builder, /^appId: (\S+)$/gm, 'appId'),
    backend: field(files.get('backend/pyproject.toml'), /^packages = \["src\/(\w+)"\]$/gm, 'backend'),
    python: files.get(pinFile).trim(),
  }
  // 旧版本没有独立开关文件，仍可查看配置和升级运行时。
  const switches = switchesFile(config.backend)
  if (Object.hasOwn(app, 'crashReports') || fs.existsSync(path.join(root, switches))) {
    const source = read(root, switches)
    files.set(switches, source)
    Object.assign(config, readFeatures(source, app))
  }
  return { config: validate(config), files }
}

export function settings(files, config, create) {
  const { name, product, version, python, width, height } = config
  const pkg = JSON.parse(files.get('package.json'))
  if (create) {
    pkg.name = name
    pkg.description = name + ' desktop application'
    delete pkg.bin
    delete pkg.scripts['create:app']
    delete pkg.scripts['pack:cli']
    delete pkg.scripts['framework:upgrade']
  }
  pkg.version = version
  const app = JSON.parse(files.get(appFile))
  Object.assign(app, { productName: product, width, height })
  const builder = files.get(builderFile)
    .replace(/^appId: \S+$/m, 'appId: ' + config['app-id'])
    .replace(/^productName: ".*"$/m, 'productName: ' + JSON.stringify(product))
  const changes = new Map([
    ['package.json', json(pkg)], [builderFile, builder], [pinFile, python + '\n'],
  ])
  if (config.features) {
    const source = files.get(switchesFile(create ? 'sample_backend' : config.backend))
    changes.set(switchesFile(config.backend), writeFeatures(source, app, config))
  }
  changes.set(appFile, json(app))
  return changes
}

export function configureProject(root, current, config, dryRun) {
  const changes = settings(current.files, config, false)
  const pending = []
  for (const [file, content] of changes) {
    // 没改的字段保留原文件，包括使用者自定义的排版。
    if (file === 'package.json' && config.version === current.config.version) continue
    if (file === pinFile && config.python === current.config.python) continue
    const old = current.files.get(file)
    if (file === appFile && content === json(JSON.parse(old))) continue
    if (content.replaceAll('\r\n', '\n') === old.replaceAll('\r\n', '\n')) continue
    const destination = path.join(root, file)
    const updated = old.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content
    pending.push({ file, destination, content: updated, old, temp: destination + '.' + randomUUID() + '.tmp' })
  }
  if (!pending.length) return console.log('配置未变化。')
  console.log('涉及文件', pending.map(item => item.file).join(', '))
  if (dryRun) return
  const applied = []
  try {
    for (const item of pending) {
      fs.writeFileSync(item.temp, item.content, { flag: 'wx', mode: fs.statSync(item.destination).mode })
    }
    for (const item of pending) {
      if (read(root, item.file) !== item.old) throw new Error('配置已被修改，请重试 ' + item.file)
      fs.renameSync(item.temp, item.destination)
      applied.push(item)
    }
  } catch (error) {
    for (const item of applied.reverse()) fs.writeFileSync(item.destination, item.old)
    throw error
  } finally {
    for (const item of pending) fs.rmSync(item.temp, { force: true })
  }
}
