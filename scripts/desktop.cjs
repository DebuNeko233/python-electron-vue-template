// 所有平台共用应用信息和文件清单。安装包只在显式 release 时构建，永不自动上传。
const fs = require('node:fs')
const path = require('node:path')
const yaml = require('js-yaml')
const { updates } = require('../src/shared/app-config.json')
const release = process.env.DESKTOP_TARGET === 'release'
const plain = process.env.DESKTOP_TARGET === 'plain'
const read = name => yaml.load(fs.readFileSync(path.join(__dirname, name), 'utf8'))
const base = read('../electron-builder.yml')
const extra = read(plain ? 'plain.yml' : 'hardened.yml')
delete extra.extends
const config = {
  ...base, ...extra,
  files: [...base.files, ...(extra.files ?? [])],
  directories: { output: process.env.DESKTOP_OUTPUT },
  win: { ...base.win, target: 'nsis' },
  mac: { target: ['dmg', 'zip'], category: 'public.app-category.utilities' },
  linux: { target: 'AppImage', category: 'Utility', executableName: require('../package.json').name },
}
if (process.platform !== 'darwin') {
  // ensureElectron 已检查本机版本。macOS 使用原始归档保留 .app 外的许可证。
  config.electronDist = path.join(path.dirname(require.resolve('electron/package.json')), 'dist')
  config.afterExtract = async ({ appOutDir }) => {
    // electron-builder 对自定义目录保留了默认应用，成品不能带入。
    fs.rmSync(path.join(appOutDir, 'resources/default_app.asar'), { force: true })
    fs.rmSync(path.join(appOutDir, 'version'), { force: true })
  }
}
if (process.platform === 'linux' && config.electronFuses) {
  // Linux 不支持 PE / Mach-O 中内嵌的 ASAR 完整性摘要。
  delete config.electronFuses.enableEmbeddedAsarIntegrityValidation
  delete config.electronFuses.onlyLoadAppFromAsar
}
if (release && updates.enabled) {
  const url = new URL(updates.feedURL)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) {
    throw new Error('Updates require an HTTPS release directory')
  }
  config.publish = [{ provider: 'generic', url: url.href }]
  if (process.platform !== 'linux') config.forceCodeSigning = true
} else {
  config.publish = null
}
module.exports = config
