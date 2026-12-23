import fs from 'node:fs'
import path from 'node:path'
import { read, readProject, settings } from './project.mjs'

export function createProject(source, target, config, dryRun) {
  const existing = fs.lstatSync(target, { throwIfNoEntry: false })
  if (existing && (!existing.isDirectory() || fs.readdirSync(target).length)) {
    throw new Error('目标须为新目录或空目录，已有内容不会被覆盖。')
  }
  const manifest = JSON.parse(read(source, 'scripts/lib/template-files.json'))
  const { files } = readProject(source)
  const output = settings(files, config, true)
  // npm 打包会过滤 .gitignore，使用单独的模板副本。
  output.set('.gitignore', read(source, 'scripts/lib/template.gitignore'))
  const { name, backend } = config
  // 仅在创建时改写模板的固定标识符，涵盖源码、测试、CI、Nuitka 和文档。
  for (const file of manifest) {
    if (output.has(file)) continue
    const text = read(source, file)
      .replaceAll('sample_backend', backend)
      .replaceAll('sample-backend', backend.replaceAll('_', '-'))
      .replaceAll('.python-electron-vue-sample', '.' + name)
      .replaceAll('SampleApp-windows-x64', name + '-windows-x64')
      .replaceAll('Sample Backend', name + ' API')
    output.set(file.replace('src/sample_backend/', 'src/' + backend + '/'), text)
  }
  output.set('README.md', '# ' + name + '\n\n' +
    '使用 Node.js 22.12+ 和 pnpm。运行 `pnpm install` 和 `pnpm dev` 开始开发。\n\n' +
    '使用 `pnpm project:info` 查看配置，`pnpm configure` 修改配置。\n\n' +
    '参阅[项目定制](docs/customization.md)、[上手教程](docs/getting-started.md)和[打包指南](docs/portable-build.md)。\n')
  output.set('CHANGELOG.md', '# 更新日志\n\n## Unreleased\n')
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
