import path from 'node:path'
import { createHash } from 'node:crypto'
import { BACK, Cancelled } from './prompt.mjs'
import { validate, windowsDevice } from './project.mjs'
import { defaultFeatures, describeFeatures, featureItems, parseFeatures, validateFeed } from './project-features.mjs'

export const labels = {
  product: '应用显示名', name: '项目包名', backend: 'Python 模块名', 'app-id': '应用 ID',
  version: '应用版本', python: 'Python 版本', width: '窗口宽度', height: '窗口高度',
}

const hints = {
  name: '使用小写英文和短横线。创建后会作为开发数据目录标识。',
  product: '可用中文，显示在窗口标题和安装包中。',
  backend: '用小写字母和下划线，以 _backend 结尾。',
  'app-id': '例如 cn.example.toolbox，首次发布后请保持不变。',
  version: '例如 1.0.0', python: '支持 3.10 到 3.15，可指定补丁版本。',
  width: '可用范围 800–8192', height: '可用范围 600–8192',
}

const presets = [
  { value: 'minimal', label: '精简项目', hint: '直接开发，保留连接状态和设置窗口' },
  { value: 'demo', label: '通信示例', hint: '体验请求、任务、事件和文件选择，可一键移除' },
]

function derived(name) {
  const module = name.replaceAll('-', '_')
  return {
    name, backend: module.endsWith('_backend') ? module : module + '_backend',
    'app-id': 'com.example.' + name,
  }
}

function defaults(current, target, name) {
  const basename = path.basename(target)
  const slug = basename.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  // 中文目录使用原名显示。不同的非英文目录也要有独立的开发数据目录。
  const chinese = /\p{Script=Han}/u.test(basename)
  if (name === undefined) {
    name = !chinese && /^[a-z]/.test(slug) && slug.length <= 64 && !windowsDevice.test(slug)
      ? slug : 'app-' + createHash('sha256').update(basename).digest('hex').slice(0, 8)
  }
  let product = name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join('')
  if (windowsDevice.test(product)) product += ' App'
  const fields = { ...current, ...derived(name), product, features: [...defaultFeatures], 'update-url': '' }
  if (chinese) {
    try { validate({ ...fields, product: basename }); fields.product = basename }
    catch { /* 目录名不适合作为可执行文件名，保留英文建议。 */ }
  }
  return fields
}

export function projectPlan(current, target, create, values) {
  const config = create ? defaults(current, target, values.name) : { ...current }
  for (const key of Object.keys(labels)) {
    if (values[key] !== undefined) config[key] = values[key]
  }
  const preset = values.preset ?? 'minimal'
  if (!presets.some(item => item.value === preset)) throw new Error('项目类型只能是 minimal 或 demo。')
  if ((values.features !== undefined || values['update-url'] !== undefined) && !config.features) {
    throw new Error('该项目还没有独立功能开关，请先迁移应用入口。')
  }
  if (values.features !== undefined) config.features = parseFeatures(values.features)
  if (values['update-url'] !== undefined) {
    if (!config.features.includes('updates')) throw new Error('请先用 --features 启用 updates。')
    validateFeed(values['update-url'])
    config['update-url'] = values['update-url']
  }
  return { preset, config: validate(config) }
}

export function validatePlan(plan) {
  if (plan.config.features?.includes('updates')) validateFeed(plan.config['update-url'])
  return { ...plan, config: validate(plan.config) }
}

export function cautions(before, after) {
  const messages = []
  if (before && before.product !== after.product) messages.push('显示名会改变可执行文件名，也可能改变用户数据目录，不会迁移旧数据。')
  if (before?.features?.includes('accounts') && !after.features.includes('accounts')) {
    messages.push('关闭账号后，无需登录即可进入应用。原数据库会保留。')
  }
  if (after.features?.includes('updates')) messages.push('启用更新后，Windows 和 macOS 的安装包需要签名。')
  return messages
}

async function editFeatures(prompt, plan) {
  let selected = plan.config.features
  while (true) {
    selected = await prompt.multi({
      title: '选择功能', items: featureItems, initial: selected,
      hint: '账号自动启用 SQLite。以后可用 pnpm configure 调整。',
    })
    if (selected === BACK) return BACK
    if (selected.includes('updates')) {
      const address = await editFeed(prompt, plan.config)
      if (address === BACK) continue
      plan.config['update-url'] = address
    }
    plan.config.features = selected
    return selected
  }
}

function editFeed(prompt, config) {
  return prompt.text({
    title: '更新源目录', initial: config['update-url'], validate: validateFeed,
    hint: '例如 https://updates.example.com/desktop/，没有更新源可返回取消勾选。',
  })
}

async function edit(prompt, key, plan, values) {
  const { config } = plan
  if (key === 'features') return editFeatures(prompt, plan)
  if (key === 'preset') {
    const preset = await prompt.select({ title: '选择项目类型', items: presets, initial: plan.preset })
    if (preset !== BACK) plan.preset = preset
    return preset
  }
  const answer = key === 'update-url' ? await editFeed(prompt, config) : await prompt.text({
    title: labels[key], initial: config[key], hint: hints[key],
    validate: value => validate({ ...config, [key]: value }),
  })
  if (answer === BACK) return BACK
  if (key === 'name') {
    const old = derived(config.name)
    for (const [field, value] of Object.entries(derived(answer))) {
      if (values[field] === undefined && config[field] === old[field]) config[field] = value
    }
  }
  config[key] = answer
  return answer
}

function reviewItems(plan, create) {
  const { config, preset } = plan
  const items = [{ value: 'confirm', label: create ? '创建项目' : '保存更改' }]
  if (create) items.push({ value: 'preset', label: '项目类型', hint: presets.find(item => item.value === preset).label })
  if (config.features) {
    items.push({ value: 'features', label: '可选功能', hint: describeFeatures(config.features) })
    if (config.features.includes('updates')) {
      items.push({ value: 'update-url', label: '更新源', hint: config['update-url'] })
    }
  }
  for (const [value, label] of Object.entries(labels)) {
    if (!create && (value === 'name' || value === 'backend')) continue
    items.push({ value, label, hint: String(config[value]) })
  }
  items.push({ value: 'cancel', label: '取消，不写入文件' })
  return items
}

// 首次创建只问常用选项，确认页也可直接修改单项。所有操作保持在内存中直到确认。
export async function wizard(prompt, plan, { create, current, values, target }) {
  const steps = create ? ['preset', 'product', 'features'].filter(key => values[key] === undefined) : []
  if (values.features !== undefined && plan.config.features.includes('updates') && !plan.config['update-url']) {
    steps.push('features')
  }
  let step = 0
  let focus = !create && !Object.keys(values).length ? 'product' : 'confirm'
  while (step >= 0) {
    if (step < steps.length) {
      step += (await edit(prompt, steps[step], plan, values)) === BACK ? -1 : 1
      continue
    }
    const warnings = cautions(create ? null : current, plan.config)
    const choice = await prompt.select({
      title: create ? '确认项目，或选择一项修改' : '选择要修改的配置',
      hint: [target, ...warnings].join('\n  '), items: reviewItems(plan, create), initial: focus,
    })
    if (choice === BACK) { step--; continue }
    if (choice === 'cancel') throw new Cancelled()
    if (choice === 'confirm') return validatePlan(plan)
    focus = (await edit(prompt, choice, plan, values)) === BACK ? choice : 'confirm'
  }
  return BACK
}
