#!/usr/bin/env node
/** 只依赖 Node.js。模板目录按脚本位置定位，用户传入的路径按调用目录定位。 */
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { configureProject, readProject, validate } from './lib/project.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const template = fs.existsSync(path.join(root, 'scripts/lib/template-files.json'))
const labels = {
  name: '项目名（小写英文和短横线）', backend: 'Python 模块名（以 _backend 结尾）',
  product: '应用显示名', 'app-id': '应用 ID', version: '桌面应用版本',
  python: 'Python 版本', width: '窗口宽度', height: '窗口高度',
}

function help() {
  if (template) console.log('创建项目  node scripts/project.mjs create [目录] [--name my-app] [--backend my_app_backend]')
  console.log(`修改配置  node scripts/project.mjs configure [目录]
查看配置  node scripts/project.mjs show [目录]
可用选项  --product "星河工具" --app-id com.example.myapp --version 1.0.0
          --python 3.12 --width 1280 --height 800
          --yes 使用默认值并跳过提问    --dry-run 仅预览，不写入文件`)
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(Object.keys(labels).map(key => [key, { type: 'string' }])),
      help: { type: 'boolean', short: 'h' }, yes: { type: 'boolean', short: 'y' },
      'dry-run': { type: 'boolean' },
    },
  })
  const [action, directory] = positionals
  if (values.help || !action) return help()
  const create = action === 'create'
  if (!['configure', 'show', 'create'].includes(action) || positionals.length > 2) {
    throw new Error('用法错误，请运行 node scripts/project.mjs --help。')
  }
  if (create && !template) throw new Error('请使用原始模板创建新项目。')
  if (!create && (values.name !== undefined || values.backend !== undefined)) {
    throw new Error('项目名和 Python 模块名仅在创建时指定。')
  }
  const dryRun = Boolean(values['dry-run'])
  const interactive = !values.yes && !dryRun && process.stdin.isTTY && process.stdout.isTTY
  const prompt = interactive && action !== 'show'
    ? createInterface({ input: process.stdin, output: process.stdout }) : null
  async function ask(label, initial) {
    if (!prompt) return initial
    const answer = await prompt.question(label + ' [' + initial + '] > ')
    return answer.trim() || initial
  }
  try {
    const dir = directory ?? (create ? await ask('创建目录', values.name ?? 'my-app') : process.cwd())
    if (create && !directory && !prompt && !values.name) throw new Error('请指定新项目目录。')
    const target = path.resolve(dir)
    const current = readProject(create ? root : target)
    if (action === 'show') {
      if (Object.keys(values).length) throw new Error('show 只接受项目目录。')
      console.log(JSON.stringify(current.config, null, 2))
      return
    }
    const fields = { ...current.config }
    if (create) {
      const slug = path.basename(target).replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      fields.name = values.name ?? await ask(labels.name, slug || 'my-app')
      const module = fields.name.replaceAll('-', '_')
      fields.backend = values.backend ?? await ask(labels.backend,
        module.endsWith('_backend') ? module : module + '_backend')
      fields.product = fields.name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join('')
      fields['app-id'] = 'com.example.' + fields.name
    }
    for (const key of ['product', 'app-id', 'version', 'python', 'width', 'height']) {
      fields[key] = values[key] ?? await ask(labels[key], fields[key])
    }
    const config = validate(fields)
    console.log((dryRun ? '预览 ' : '') + target)
    for (const [key, label] of Object.entries(labels)) {
      const old = current.config[key]
      const diff = !create && old !== config[key] ? old + ' → ' : ''
      console.log('  ' + label + '  ' + diff + config[key])
    }
    if (!create && config.product !== current.config.product) {
      console.log('显示名会改变 EXE 文件名，也可能改变 Electron 用户数据目录。不会迁移已有数据。')
    }
    if (prompt && !/^y(es)?$/i.test(await ask(create ? '创建项目？' : '应用更改？', 'y'))) return
    if (create) {
      const { createProject } = await import('./lib/create-project.mjs')
      createProject(root, target, config, dryRun)
      if (!dryRun) console.log('创建完成。进入项目目录，执行 pnpm install 和 pnpm dev。')
    } else {
      configureProject(target, current, config, dryRun)
      if (!dryRun && config.python !== current.config.python) {
        console.log('已更新 Python 版本声明。关闭开发后端后运行 pnpm setup 同步环境。')
      }
    }
  } finally {
    prompt?.close()
  }
}

main().catch(error => {
  console.error('[project]', error.message)
  process.exitCode = 1
})
