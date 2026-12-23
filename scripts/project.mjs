#!/usr/bin/env node
/** 只依赖 Node.js。模板目录按脚本位置定位，用户传入的路径按调用目录定位。 */
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { configureProject, readProject, validate } from './lib/project.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const labels = {
  name: '项目名（小写英文和短横线）', backend: 'Python 模块名（以 _backend 结尾）',
  product: '应用显示名', 'app-id': '应用 ID', version: '桌面应用版本',
  python: 'Python 版本', width: '窗口宽度', height: '窗口高度',
}

function help(template) {
  if (template) console.log('创建项目  node scripts/project.mjs create [目录] [--preset minimal|demo] [--name my-app] [--backend my_app_backend]')
  if (template) console.log('升级运行时  node scripts/project.mjs upgrade <项目目录> [--module electron|python] [--yes]')
  console.log(`修改配置  node scripts/project.mjs configure [目录]
查看配置  node scripts/project.mjs show [目录]
可用选项  --product "星河工具" --app-id com.example.myapp --version 1.0.0
          --python 3.12 --width 1280 --height 800
          --yes 使用默认值并跳过提问    --dry-run 仅预览，不写入文件`)
}

async function projectOptions(current, { create, prompt, ask, values, target }) {
  const fields = { ...current }
  let preset = values.preset
  let advanced = !create
  // 交互时只重问无效字段，避免最后一步才报错、整轮重填。
  async function choose(key, initial, inquire = true) {
    if (values[key] !== undefined || !prompt || !inquire) {
      const input = values[key] ?? initial
      validate({ ...current, [key]: input })
      return input
    }
    while (true) {
      const input = await ask(labels[key], initial)
      try {
        validate({ ...current, [key]: input })
        return input
      } catch (error) {
        console.error(error.message)
      }
    }
  }
  if (create) {
    if (preset === undefined) {
      do {
        preset = await ask('项目类型（minimal 精简首页，demo 通信示例）', 'minimal')
      } while (!['minimal', 'demo'].includes(preset))
    }
    if (!['minimal', 'demo'].includes(preset)) throw new Error('项目类型只能是 minimal 或 demo。')
    const slug = path.basename(target).replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    fields.name = await choose('name', /^[a-z]/.test(slug) ? slug : 'my-app')
    fields.product = fields.name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join('')
    fields['app-id'] = 'com.example.' + fields.name
  }
  fields.product = await choose('product', fields.product)
  if (create) {
    advanced = /^y(es)?$/i.test(await ask('自定义 Python 模块、应用 ID、版本或窗口大小？', 'n'))
    const module = fields.name.replaceAll('-', '_')
    fields.backend = await choose('backend', module.endsWith('_backend') ? module : module + '_backend', advanced)
  }
  for (const key of ['app-id', 'version', 'python', 'width', 'height']) {
    fields[key] = await choose(key, fields[key], advanced)
  }
  return { config: validate(fields), preset }
}

function nextSteps(target, preset) {
  const directory = path.relative(process.cwd(), target) || '.'
  console.log('\n创建完成。接下来运行')
  if (directory !== '.') {
    const quoted = process.platform === 'win32'
      ? "Set-Location -LiteralPath '" + directory.replaceAll("'", "''") + "'"
      : "cd -- '" + directory.replaceAll("'", "'\\''") + "'"
    console.log(quoted)
  }
  console.log('pnpm install\npnpm dev\n')
  console.log(preset === 'demo'
    ? '完成示例体验后，执行 pnpm demo:remove 预览清理清单。参阅 docs/remove-demo.md。'
    : '首页位于 src/renderer/src/views/HomeView.vue。参阅 docs/extend-features.md。')
}

async function main(generator, args) {
  const template = Boolean(generator)
  const { positionals, values } = parseArgs({
    args, allowPositionals: true,
    options: {
      ...Object.fromEntries(Object.keys(labels).map(key => [key, { type: 'string' }])),
      preset: { type: 'string' }, module: { type: 'string' }, help: { type: 'boolean', short: 'h' }, yes: { type: 'boolean', short: 'y' },
      'dry-run': { type: 'boolean' },
    },
  })
  const [action, directory] = positionals
  if (values.help || !action) return help(template)
  if (action === 'upgrade') {
    if (!template || !directory || positionals.length !== 2 ||
      Object.keys(values).some(key => !['yes', 'dry-run', 'module'].includes(key))) {
      throw new Error('请从新模板执行 upgrade <项目目录> [--module electron|python] [--yes]。')
    }
    return generator.upgrade(path.resolve(directory), values.yes && !values['dry-run'], values.module)
  }
  if (values.module !== undefined) throw new Error('--module 仅适用于 upgrade')
  const create = action === 'create'
  if (!['configure', 'show', 'create'].includes(action) || positionals.length > 2) {
    throw new Error('用法错误，请运行 node scripts/project.mjs --help。')
  }
  if (create && !template) throw new Error('请使用原始模板创建新项目。')
  if (!create && [values.preset, values.name, values.backend].some(item => item !== undefined)) {
    throw new Error('项目类型、项目名和 Python 模块名仅在创建时指定。')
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
    if (create) generator.checkDestination(target)
    const current = readProject(create ? root : target)
    if (action === 'show') {
      if (Object.keys(values).length) throw new Error('show 只接受项目目录。')
      const preset = fs.existsSync(path.join(target, 'src/renderer/src/demo/Workspace.vue')) ? 'demo' : 'minimal'
      console.log(JSON.stringify({ ...current.config, preset }, null, 2))
      return
    }
    const { config, preset } = await projectOptions(current.config, { create, prompt, ask, values, target })
    if (create) console.log('项目类型  ' + preset)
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
      generator.createProject(root, target, config, dryRun, preset)
      if (!dryRun) nextSteps(target, preset)
    } else {
      configureProject(target, current, config, dryRun)
      if (!dryRun && config.python !== current.config.python) {
        console.log('已更新 Python 版本声明。关闭开发后端后运行 pnpm run setup 同步环境。')
      }
    }
  } finally {
    prompt?.close()
  }
}

export async function run(generator, args) {
  try {
    await main(generator, args)
  } catch (error) {
    console.error('[project]', error.message)
    process.exitCode = 1
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const generator = new URL('../packages/create-python-electron-vue/create-project.mjs', import.meta.url)
  await run(fs.existsSync(generator) ? await import(generator) : null, process.argv.slice(2))
}
