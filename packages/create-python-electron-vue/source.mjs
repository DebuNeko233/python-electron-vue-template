import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// 独立 npm 包包含清单快照。开发时直接读取工作树，不复制模板。
const bundled = new URL('./template/', import.meta.url)
export const source = fs.existsSync(new URL('package.json', bundled))
  ? bundled : new URL('../../', import.meta.url)
export const sourceRoot = fileURLToPath(source)
export const manifest = JSON.parse(fs.readFileSync(new URL('./template-files.json', import.meta.url), 'utf8'))
export function asset(filename) {
  return fs.readFileSync(new URL(filename, import.meta.url), 'utf8')
}
