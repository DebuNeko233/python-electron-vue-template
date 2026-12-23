#!/usr/bin/env node
/** 脚手架和生成项目共用此入口，安装依赖前只需要 Node.js。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { configureProject, readProject } from './lib/project.mjs'
import { accountCommand, describeFeatures } from './lib/project-features.mjs'
import { cautions, labels, projectPlan, validatePlan, wizard } from './lib/project-wizard.mjs'
import { createPrompt, BACK, Cancelled } from './lib/prompt.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

function help(template) {
  if (template) console.log(`创建项目  node scripts/project.mjs create [目录] [--preset minimal|demo] [--name my-app] [--backend my_app_backend]
升级运行时  node scripts/project.mjs upgrade <项目目录> [--module electron|python] [--yes]`)
  console.log(`修改配置  node scripts/project.mjs configure [目录]
查看配置  node scripts/project.mjs show [目录]

交互向导  ↑↓ 移动   空格 多选   回车 确认   Esc 返回   Ctrl+C 取消
可选功能  --features sqlite,accounts,crash-reports,updates
          完整列表会替换当前选择。accounts 需要 SQLite。--features none 关闭全部。
          updates 需要 --update-url https://updates.example.com/desktop/
应用参数  --product "星河工具" --app-id com.example.myapp --version 1.0.0
          --python 3.12 --width 1280 --height 800
          --yes 采用默认值并跳过提问    --dry-run 仅预览，不写入文件`)
}

function summary(target, plan, current, dryRun) {
  const { preset, config } = plan
  console.log((dryRun ? '预览 ' : '') + target)
  if (!current) console.log('  项目类型  ' + preset)
  for (const [key, label] of Object.entries(labels)) {
    const diff = current && current[key] !== config[key] ? current[key] + ' → ' : ''
    console.log('  ' + label + '  ' + diff + config[key])
  }
  if (config.features) {
    const prior = current && describeFeatures(current.features)
    const selected = describeFeatures(config.features)
    console.log('  可选功能  ' + (prior && prior !== selected ? prior + ' → ' : '') + selected)
    if (config.features.includes('updates')) console.log('  更新源  ' + config['update-url'])
  }
  for (const note of cautions(current, config)) console.log('  ' + note)
}

function nextSteps(target, { preset, config }) {
  const directory = path.relative(process.cwd(), target) || '.'
  console.log('\n创建完成。接下来运行')
  if (directory !== '.') {
    console.log(process.platform === 'win32'
      ? "Set-Location -LiteralPath '" + directory.replaceAll("'", "''") + "'"
      : "cd -- '" + directory.replaceAll("'", "'\\''") + "'")
  }
  console.log('pnpm install')
  if (config.features.includes('accounts')) console.log(accountCommand)
  console.log('pnpm dev\n')
  if (config.features.includes('accounts')) console.log('首次创建开发账号时，按提示输入密码。没有预设密码。')
  console.log(preset === 'demo'
    ? '完成示例体验后，用 pnpm demo:remove 预览清理清单。'
    : '首页位于 src/renderer/src/views/HomeView.vue。参阅 docs/extend-features.md。')
}

async function main(generator, args) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true,
    options: {
      ...Object.fromEntries([...Object.keys(labels), 'preset', 'module', 'features', 'update-url'].map(
        key => [key, { type: 'string' }],
      )),
      help: { type: 'boolean', short: 'h' }, yes: { type: 'boolean', short: 'y' },
      'dry-run': { type: 'boolean' },
    },
  })
  const [action, directory] = positionals
  if (values.help || !action) return help(generator)
  if (action === 'upgrade') {
    if (!generator || !directory || positionals.length !== 2 ||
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
  if (create && !generator) throw new Error('请使用原始模板创建新项目。')
  if (!create && [values.preset, values.name, values.backend].some(item => item !== undefined)) {
    throw new Error('项目类型、项目名和 Python 模块名仅在创建时指定。')
  }
  const dryRun = Boolean(values['dry-run'])
  const interactive = !values.yes && !dryRun && process.stdin.isTTY && process.stdout.isTTY
  if (create && !directory && !interactive && !values.name) throw new Error('请指定新项目目录。')
  const current = readProject(create ? root : path.resolve(directory ?? '.'))
  if (action === 'show') {
    if (Object.keys(values).length) throw new Error('show 只接受项目目录。')
    const preset = fs.existsSync(path.resolve(directory ?? '.', 'src/renderer/src/demo/Workspace.vue')) ? 'demo' : 'minimal'
    console.log(JSON.stringify({ ...current.config, preset }, null, 2))
    return
  }

  const prompt = interactive ? createPrompt() : null
  let dir = directory ?? (create ? values.name ?? 'my-app' : '.')
  let target, plan
  try {
    if (prompt) console.log(create ? '\n  创建桌面应用  ·  Python + Electron + Vue\n' : '\n  配置桌面应用\n')
    const askDirectory = create && !directory && prompt
    while (true) {
      if (askDirectory) {
        dir = await prompt.text({
          title: '项目目录', initial: dir, hint: '使用空目录或新目录，支持中文和空格。',
          validate: value => generator.checkDestination(path.resolve(value)),
        })
        if (dir === BACK) throw new Cancelled()
      }
      const next = path.resolve(dir)
      if (create) generator.checkDestination(next)
      if (next !== target) plan = projectPlan(current.config, next, create, values)
      target = next
      if (!prompt) {
        plan = validatePlan(plan)
        summary(target, plan, create ? null : current.config, dryRun)
        break
      }
      const result = await wizard(prompt, plan, { create, current: current.config, values, target })
      if (result !== BACK) {
        plan = result
        break
      }
      if (!askDirectory) throw new Cancelled()
    }
  } finally {
    prompt?.close()
  }

  if (create) {
    generator.createProject(root, target, plan.config, dryRun, plan.preset)
    if (!dryRun) nextSteps(target, plan)
  } else {
    configureProject(target, current, plan.config, dryRun)
    if (dryRun) return
    if (plan.config.python !== current.config.python) console.log('请关闭开发后端并运行 pnpm run setup 同步 Python 环境。')
    if (plan.config.features?.includes('accounts') && !current.config.features.includes('accounts')) {
      console.log('首次启用登录，请在项目目录创建开发账号\n' + accountCommand)
    }
  }
}

export async function run(generator, args) {
  try {
    await main(generator, args)
  } catch (error) {
    if (error instanceof Cancelled) return console.log('\n已取消，未写入文件。')
    console.error('[project]', error.message)
    process.exitCode = 1
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const generator = new URL('../packages/create-python-electron-vue/create-project.mjs', import.meta.url)
  await run(fs.existsSync(generator) ? await import(generator) : null, process.argv.slice(2))
}
