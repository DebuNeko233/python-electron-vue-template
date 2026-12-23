/** 只随示例项目生成。默认预览，确认后把原文件移到项目外的独立备份目录。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { read, readProject } from './lib/project.mjs'
import { demoChanges, digest } from './lib/demo-preset.mjs'
import { acquireBuildLock } from './lib/build-lock.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const inventory = 'scripts/demo-files.json'

function removeDemo() {
  const { values } = parseArgs({ options: {
    yes: { type: 'boolean', short: 'y' }, 'dry-run': { type: 'boolean' },
  } })
  const project = readProject(root)
  const pkg = JSON.parse(project.files.get('package.json'))
  const originals = new Map()
  for (const [file, hash] of Object.entries(JSON.parse(read(root, inventory)))) {
    const content = read(root, file)
    if (digest(content) !== hash) throw new Error('文件已修改，请手动处理 ' + file)
    originals.set(file, content)
  }
  const changes = demoChanges(originals, project.config.backend)
  if (changes.size !== originals.size) throw new Error('示例清单不匹配。')
  delete pkg.scripts['demo:remove']
  changes.set('package.json', JSON.stringify(pkg, null, 2) + '\n')
  for (const file of [inventory, 'scripts/remove-demo.mjs', 'scripts/lib/demo-preset.mjs']) {
    changes.set(file, null)
  }
  for (const [file, replacement] of changes) {
    if (!originals.has(file)) originals.set(file, read(root, file))
    console.log(replacement === null ? '移出' : '更新', file)
  }
  if (!values.yes || values['dry-run']) {
    console.log('仅预览。停止开发服务并确认没有业务引用后，运行 pnpm demo:remove --yes。')
    return
  }
  const backup = fs.mkdtempSync(path.join(path.dirname(root), path.basename(root) + '-demo-'))
  console.log('原文件备份', backup)
  const moved = []
  try {
    for (const [file, content] of changes) {
      const from = path.join(root, file)
      const to = path.join(backup, file)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      if (read(root, file) !== originals.get(file)) throw new Error('文件已变更 ' + file)
      fs.renameSync(from, to)
      moved.push({ from, to, content })
      if (content !== null) fs.writeFileSync(from, content, { flag: 'wx' })
    }
  } catch (error) {
    for (const { from, to, content } of moved.reverse()) {
      if (fs.existsSync(from) && fs.readFileSync(from, 'utf8') !== content) continue
      fs.copyFileSync(to, from)
    }
    throw error
  }
  const directory = path.join(root, 'src/renderer/src/demo')
  if (fs.readdirSync(directory).length === 0) fs.rmdirSync(directory)
  console.log('已切换到 views/HomeView.vue。运行 pnpm check 和 pnpm dev 验证项目。')
}

try {
  const release = await acquireBuildLock(root)
  try { removeDemo() } finally { release() }
} catch (error) {
  console.error('[demo]', error.message)
  process.exitCode = 1
}
