/** 创建精简项目和移除示例使用同一份规则。只识别固定文件和完整的入口行。 */
import { createHash } from 'node:crypto'

export function digest(text) {
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex')
}

export function demoChanges(files, backend) {
  const root = 'backend/src/' + backend + '/'
  const changes = new Map()
  for (const file of files.keys()) {
    if (file.startsWith('src/renderer/src/demo/') || [
      'src/main/demo-smoke.ts', root + 'api/demo.py', root + 'services/demo_jobs.py',
      'backend/tests/test_demo.py', 'backend/tests/test_jobs.py',
    ].includes(file)) changes.set(file, null)
  }

  function edit(file, replacements) {
    const text = files.get(file)
    const lines = text.split(/\r?\n/)
    for (const [before, after] of replacements) {
      const index = lines.indexOf(before)
      if (index === -1 || lines.lastIndexOf(before) !== index) {
        throw new Error('无法唯一定位示例入口 ' + file)
      }
      if (after) lines[index] = after
      else lines.splice(index, 1)
    }
    changes.set(file, lines.join(text.includes('\r\n') ? '\r\n' : '\n'))
  }
  edit('src/renderer/src/App.vue', [
    ["import Workspace from './demo/Workspace.vue'", "import Workspace from './views/HomeView.vue'"],
  ])
  edit(root + 'main.py', [
    ['from .api.demo import router as demo_router'],
    ['    app.include_router(demo_router)'],
  ])
  edit('src/main/packaged-smoke.ts', [
    ["import { checkDemo } from './demo-smoke'"],
    ['    await checkDemo(browser)'],
  ])
  return changes
}
