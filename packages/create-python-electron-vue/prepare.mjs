import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { manifest } from './source.mjs'
import { read } from '../../scripts/lib/project.mjs'

const checkout = fileURLToPath(new URL('../../', import.meta.url))
const output = fileURLToPath(new URL('./template', import.meta.url))
const marker = path.join(output, '.generated')
if (fs.existsSync(output)) {
  if (!fs.existsSync(marker)) throw new Error('Unexpected template directory. Refusing to overwrite.')
  fs.rmSync(output, { recursive: true })
}
if (!process.argv.includes('--clean')) {
  fs.mkdirSync(output)
  fs.writeFileSync(marker, 'generated')
  for (const name of [...manifest, 'scripts/remove-demo.mjs', 'scripts/lib/demo-preset.mjs']) {
    const content = read(checkout, name)
    const target = path.join(output, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content, { flag: 'wx' })
  }
}
