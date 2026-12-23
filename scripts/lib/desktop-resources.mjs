import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

function input(root, name) {
  if (typeof name !== 'string' || !name || /[\\:\x00-\x1f]/.test(name)) throw new Error('Invalid resource path')
  let file = root
  for (const part of name.split('/')) {
    if (!part || part.startsWith('.') || /[ .]$/.test(part)) throw new Error('Invalid resource path: ' + name)
    file = path.join(file, part)
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Linked resource: ' + name)
  }
  if (!fs.statSync(file).isFile() || /\.(?:py[ico]?|tsx?|m?js|vue|pem|pfx|p12|key)$/i.test(name)) {
    throw new Error('Unexpected resource: ' + name)
  }
  return file
}

// 只复制明确登记的单个资源。现场生成的文件、密钥和整个开发目录不在默认清单内。
export function stageAssets(root, destination) {
  const { assets } = JSON.parse(fs.readFileSync(path.join(root, 'desktop-resources.json'), 'utf8'))
  const names = new Set()
  for (const name of assets) {
    const source = input(root, 'assets/' + name)
    if (names.has(name.toLowerCase())) throw new Error('Duplicate resource: ' + name)
    names.add(name.toLowerCase())
    const target = path.join(destination, 'assets', name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
  }
  return assets
}

export function checkAssets(root, destination, assets) {
  const hash = name => createHash('sha256').update(fs.readFileSync(name)).digest('hex')
  for (const name of assets) {
    if (hash(input(root, 'assets/' + name)) !== hash(input(destination, 'assets/' + name))) {
      throw new Error('Packaged resource mismatch: ' + name)
    }
  }
}

// 只有通过成品验收的目录才替换上次发行物。失败时原安装包和更新元数据一起保留。
export function promoteInstallers(staging, destination) {
  const previous = staging + '.previous'
  const hadRelease = fs.existsSync(destination)
  if (hadRelease) fs.renameSync(destination, previous)
  try {
    fs.renameSync(staging, destination)
  } catch (error) {
    if (hadRelease) fs.renameSync(previous, destination)
    throw error
  }
  if (hadRelease) {
    try { fs.rmSync(previous, { recursive: true, force: true, maxRetries: 3 }) }
    catch { console.warn('[build] Previous release retained:', previous) }
  }
}
