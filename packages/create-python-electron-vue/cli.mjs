#!/usr/bin/env node
import { source } from './source.mjs'
import * as generator from './create-project.mjs'
const { run } = await import(new URL('scripts/project.mjs', source))
const args = process.argv.slice(2)
// 兼容 npm create / pnpm create 隐含的 create 子命令。
if (!['create', 'configure', 'show', 'upgrade', '-h', '--help'].includes(args[0])) args.unshift('create')
await run(generator, args)
