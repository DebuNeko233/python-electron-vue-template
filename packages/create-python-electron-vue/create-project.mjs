import fs from 'node:fs'
import path from 'node:path'
import { asset, manifest, source as template } from './source.mjs'
import { inventory } from './upgrade.mjs'
export { upgrade } from './upgrade.mjs'
const { read, readProject, settings } = await import(new URL('scripts/lib/project.mjs', template))
const { accountCommand } = await import(new URL('scripts/lib/project-features.mjs', template))
const { demoChanges, digest } = await import(new URL('scripts/lib/demo-preset.mjs', template))

export function checkDestination(target) {
  const existing = fs.lstatSync(target, { throwIfNoEntry: false })
  if (existing && (!existing.isDirectory() || fs.readdirSync(target).length)) {
    throw new Error('目标须为新目录或空目录，已有内容不会被覆盖。')
  }
  return existing
}

export function createProject(source, target, config, dryRun, preset) {
  // 提问期间目标目录可能被另一进程写入，开始创建前重新核对。
  const existing = checkDestination(target)
  const { files } = readProject(source)
  const output = settings(files, config, true)
  // npm 打包会过滤 .gitignore，使用单独的模板副本。
  output.set('.gitignore', asset('template.gitignore'))
  const { name, backend } = config
  // 仅在创建时改写模板的固定标识符，涵盖源码、测试、CI、Nuitka 和文档。
  for (const file of manifest) {
    const destination = file.replace('src/sample_backend/', 'src/' + backend + '/')
    if (output.has(destination)) continue
    if (file.startsWith('packages/')) {
      output.set(file, read(source, file))
      continue
    }
    const text = read(source, file)
      .replaceAll('sample_backend', backend)
      .replaceAll('sample-backend', backend.replaceAll('_', '-'))
      .replaceAll('.python-electron-vue-sample', '.' + name)
      .replaceAll('SampleApp-windows-x64', name + '-windows-x64')
      .replaceAll('Sample Backend', name + ' API')
    output.set(destination, text)
  }
  const changes = demoChanges(output, backend)
  if (preset === 'minimal') {
    for (const [file, content] of changes) {
      if (content === null) output.delete(file)
      else output.set(file, content)
    }
  } else if (preset === 'demo') {
    const pkg = JSON.parse(output.get('package.json'))
    pkg.scripts['demo:remove'] = 'node scripts/remove-demo.mjs'
    output.set('package.json', JSON.stringify(pkg, null, 2) + '\n')
    const hashes = Object.fromEntries([...changes.keys()].map(file => [file, digest(output.get(file))]))
    output.set('scripts/demo-files.json', JSON.stringify(hashes, null, 2) + '\n')
    for (const file of ['scripts/remove-demo.mjs', 'scripts/lib/demo-preset.mjs']) {
      output.set(file, read(source, file))
    }
  } else throw new Error('未知项目类型')
  output.set('README.md', asset('project-readme.md')
    .replace(/\{\{setup\}\}(\r?\n)/, config.features.includes('accounts') ? accountCommand + '$1' : '')
    .replaceAll('{{name}}', name).replaceAll('{{backend}}', backend))
  output.set('CHANGELOG.md', '# 更新日志\n\n## Unreleased\n')
  output.set('framework.json', inventory(output))
  if (dryRun) return
  // 独占创建，不删除已有目录。失败时只回收本次成功创建的文件。
  const created = []
  const dirs = new Set()
  try {
    if (!existing) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.mkdirSync(target)
      dirs.add(target)
    }
    for (const [file, content] of output) {
      const destination = path.join(target, file)
      let directory = target
      for (const part of file.split('/').slice(0, -1)) {
        directory = path.join(directory, part)
        if (!dirs.has(directory)) {
          fs.mkdirSync(directory)
          dirs.add(directory)
        }
      }
      fs.writeFileSync(destination, content, { flag: 'wx' })
      created.push(destination)
    }
  } catch (error) {
    for (const file of created.reverse()) fs.rmSync(file, { force: true })
    for (const dir of [...dirs].reverse()) {
      try { fs.rmdirSync(dir) } catch { /* 保留并发写入的其他文件 */ }
    }
    throw error
  }
}
