/**
 * 统一后端开发命令：自动选择 uv，在 backend 工作目录创建/复用虚拟环境。
 * 不必手动激活 .venv，也不要直接执行含相对导入的 main.py。
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ensureUv } from './uv-bootstrap.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const backend = path.join(root, 'backend')
const environment = path.join(backend, '.venv')
const command = process.argv[2] ?? 'setup'

function run(args, options = {}) {
  const result = spawnSync(uv, args, {
    // 在 backend 下执行，uv 才能解析 pyproject.toml 和 .python-version。
    cwd: backend,
    stdio: 'inherit',
    shell: false,
    ...options,
  })
  if (result.error) {
    console.error('Failed to launch uv: ' + result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function accountArguments() {
  const usage = '用法  pnpm account:add <用户名> [--grant desktop.files] [--grant desktop.logs]'
  let args
  try {
    // 只允许新增账号，禁止透传底层管理命令中的删除等选项。
    args = parseArgs({
      args: process.argv.slice(3), allowPositionals: true,
      options: { grant: { type: 'string', multiple: true, default: [] } },
    })
  } catch {
    console.error(usage)
    process.exit(1)
  }
  const [username] = args.positionals
  if (args.positionals.length !== 1 || !/^[\p{L}\p{N}_.-]{1,64}$/u.test(username) ||
      args.values.grant.some(value => !/^[a-z][a-z0-9._-]{0,63}$/.test(value))) {
    console.error(usage)
    process.exit(1)
  }
  if (!process.stdin.isTTY) {
    console.error('请在交互式终端运行，按提示输入密码。')
    process.exit(1)
  }
  // 与 dev:backend 一样在 backend 下解析相对目录。
  const configured = process.env.APP_DATA_DIR || path.join(os.homedir(), '.python-electron-vue-sample')
  const folder = configured.replace(/^~(?=[/\\]|$)/, () => os.homedir())
  return [path.resolve(backend, folder, 'desktop.sqlite3'),
    ...args.values.grant.map(value => '--grant=' + value), '--', username]
}

// 先检查参数，避免仅为显示用法而安装 uv。
const account = command === 'account:add' ? accountArguments() : null
// 全局无 uv 时自动使用项目 .tools/ 下经过校验的版本。
const uv = await ensureUv()

switch (command) {
  case 'account:add':
    console.log('请在提示后输入两次相同的密码（12–256 个字符）。')
    run(['run', 'python', '-m', 'python_desktop_runtime.admin', ...account])
    console.log('本地账号已创建。')
    break
  case 'setup':
    run(['sync'])
    break
  case 'use': {
    const version = process.argv[3]
    if (!version || !/^3\.(10|11|12|13|14|15)(\.\d+)?$/.test(version)) {
      console.error('Usage: pnpm python:use 3.11 (or 3.12.9)')
      process.exit(1)
    }
    // A complete replacement is easier to understand than in-place migration.
    // Do not delete anything except the project's own virtual environment.
    fs.rmSync(environment, { recursive: true, force: true })
    run(['python', 'install', version])
    // 更新 .python-version 会影响开发和下一次绿色打包所选的解释器。
    run(['python', 'pin', version])
    run(['sync'])
    run(['run', 'python', '-c', 'import sys; print("Active Python:", sys.version)'])
    break
  }
  case 'run':
    // 使用包入口 -m 以保留 from .api 等相对导入所需的包上下文。
    run(['run', 'python', '-m', 'sample_backend', '--dev'], {
      env: { ...process.env, APP_RESOURCE_DIR: path.join(root, 'assets') },
    })
    break
  case 'test':
    run(['run', '--group', 'dev', 'pytest', '-q', 'tests', '../packages/python-desktop-runtime/tests'])
    break
  case 'info':
    run(['run', 'python', '-c', 'import sys; print(sys.executable); print(sys.version)'])
    break
  case 'list':
    run(['python', 'list'])
    break
  default:
    console.error('Unknown python command: ' + command)
    process.exit(1)
}
