/**
 * 启动实际打包的 Electron 应用，覆盖 Electron 启动及其管理的 Python。
 * 不与独立 Python 冒烟测试合并，因为这里重点验证进程所有权。
 */

import assert from 'node:assert/strict'
import appConfig from '../../src/shared/app-config.json' with { type: 'json' }
import { spawn } from 'node:child_process'
import { isWindowsPidAlive } from './helpers.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const arch = process.arch === 'arm64' ? '-arm64' : ''
const defaultFolder = windows ? 'win-unpacked' : mac ? 'mac' + arch : 'linux' + arch + '-unpacked'
const dir = path.resolve(process.argv[2] ?? path.join('dist', defaultFolder))
const executable = windows ? path.join(dir, appConfig.productName + '.exe') : mac
  ? path.join(dir, appConfig.productName + '.app', 'Contents/MacOS', appConfig.productName)
  : path.join(dir, JSON.parse(fs.readFileSync('package.json', 'utf8')).name)
assert.ok(fs.existsSync(executable), 'Missing packaged application: ' + executable)

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-electron-smoke-'))
const reportPath = path.join(folder, 'report.json')

function launch() {
  return new Promise((resolve, reject) => {
    const args = ['--smoke-test', '--user-data-dir=' + path.join(folder, 'profile')]
    if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      args.push('--ozone-platform=headless', '--disable-gpu')
    }
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, APP_SMOKE_REPORT: reportPath },
    })
    const timeout = setTimeout(() => {
      child.kill()
      reject(new Error('Packaged Electron did not exit within 45 seconds'))
    }, 45_000)

    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(timeout)
      resolve(code ?? -1)
    })
  })
}

try {
  const exitCode = await launch()
  assert.ok(fs.existsSync(reportPath), 'Electron did not produce the smoke test report')
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
  if (exitCode !== 0 || report.exitCode !== 0) {
    console.error('Packaged Electron smoke report:', JSON.stringify(report))
  }
  assert.equal(exitCode, 0, 'Electron executable exited with failure')
  assert.equal(report.exitCode, 0, 'Electron reported a failed backend lifecycle')
  assert.ok(Number.isInteger(report.pythonPid) && report.pythonPid > 0)

  // Electron 正常退出后，它自己创建的 Python 必须被正确清理。
  if (windows) assert.equal(isWindowsPidAlive(report.pythonPid), false, 'A managed Python process was left running')
  else assert.throws(() => process.kill(report.pythonPid, 0), { code: 'ESRCH' })
  console.log('Packaged Electron smoke passed: launched Python, HTTP and event stream checks, clean process exit')
} finally {
  fs.rmSync(folder, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 })
}
