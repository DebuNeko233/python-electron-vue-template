/** 功能列表同时供命令行、交互向导和项目配置使用。 */
export const featureItems = [
  { value: 'sqlite', label: 'SQLite 本地存储', hint: '保存设置和业务数据' },
  { value: 'accounts', label: '账号登录与权限', hint: '需要 SQLite，首次运行前创建账号', requires: ['sqlite'] },
  { value: 'crash-reports', label: '本地崩溃记录', hint: '仅保存在本机' },
  { value: 'updates', label: '安装包自动更新', hint: '需要 HTTPS 更新源，Windows 和 macOS 需签名' },
]

export const defaultFeatures = ['crash-reports']
export const accountCommand = 'pnpm account:add developer --grant desktop.files --grant desktop.logs'

export function parseFeatures(value) {
  if (value === 'none') return []
  const selected = new Set(value.split(',').map(part => part.trim()))
  for (const name of selected) {
    const item = featureItems.find(option => option.value === name)
    if (!item) throw new Error('--features 可用 sqlite,accounts,crash-reports,updates 或 none。')
    for (const dependency of item.requires ?? []) selected.add(dependency)
  }
  return featureItems.map(item => item.value).filter(name => selected.has(name))
}

export function describeFeatures(features) {
  return featureItems.filter(item => features.includes(item.value)).map(item => item.label).join('、') || '未启用可选功能'
}

export function validateFeed(value) {
  const url = URL.parse(value)
  if (!/^https:\/\/[^/]/i.test(value) || !url || url.username || url.password ||
      /[\\?#\s]/.test(value)) {
    throw new Error('自动更新需要 HTTPS 目录地址，请填写 --update-url，不能含凭据、查询参数或片段。')
  }
}

export const switchesFile = backend => 'backend/src/' + backend + '/desktop_features.py'
const flags = { sqlite: 'STORAGE', accounts: 'ACCOUNTS' }

function assignment(name) {
  return new RegExp('^' + name + ' = (True|False)(?=[ \\t]*(?:#.*)?\\r?$)', 'gm')
}

export function readFeatures(source, app) {
  const features = []
  for (const [key, name] of Object.entries(flags)) {
    const found = [...source.matchAll(assignment(name))]
    if (found.length !== 1) throw new Error('无法唯一定位 desktop_features.py 中的 ' + name)
    if (found[0][1] === 'True') features.push(key)
  }
  if (app.crashReports !== false) features.push('crash-reports')
  if (app.updates?.enabled) features.push('updates')
  return { features, 'update-url': app.updates?.feedURL ?? '' }
}

export function writeFeatures(source, app, config) {
  for (const [key, name] of Object.entries(flags)) {
    source = source.replace(assignment(name), name + ' = ' + (config.features.includes(key) ? 'True' : 'False'))
  }
  app.crashReports = config.features.includes('crash-reports')
  app.updates = { ...app.updates, enabled: config.features.includes('updates'), feedURL: config['update-url'] }
  return source
}
