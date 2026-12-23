import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveProcessCommand } from '../../scripts/lib/process-command.mjs'
const cwd = fileURLToPath(new URL('./', import.meta.url))
fs.mkdirSync(path.join(cwd, '../../dist/modules'), { recursive: true })
const { command, args } = resolveProcessCommand('npm', ['pack', '--pack-destination', '../../dist/modules'])
execFileSync(command, args, { cwd, stdio: 'inherit' })
