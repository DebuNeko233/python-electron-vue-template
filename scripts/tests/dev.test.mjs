import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// 假 npm 启动独立的长驻子进程，前端退出时必须连同 npm 一起回收。
for (const [args, code] of [[[], 0], [['--combined'], 7]]) {
  test('development launcher propagates exit code ' + code + ' and stops its process group',
    { skip: process.platform === 'win32' }, t => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-dev-'))
      t.after(() => fs.rmSync(root, { recursive: true, force: true }))
      const scripts = path.join(root, 'scripts')
      fs.mkdirSync(scripts)
      for (const name of ['dev.mjs', 'windows-terminal.mjs']) {
        fs.copyFileSync(new URL('../' + name, import.meta.url), path.join(scripts, name))
      }
      fs.writeFileSync(path.join(scripts, 'uv-bootstrap.mjs'), 'export async function ensureUv() {}')
      fs.writeFileSync(path.join(root, 'npm'), `#!/bin/sh
if [ "$2" = dev:backend ]; then
  sh -c 'trap "touch stopped; exit 0" TERM; touch ready; while true; do sleep 0.1; done' &
  wait
else
  while [ ! -f ready ]; do sleep 0.05; done
  exit ${code}
fi
`, { mode: 0o755 })
      const run = spawnSync(process.execPath, ['scripts/dev.mjs', ...args], {
        cwd: root, env: { ...process.env, PATH: root + ':' + process.env.PATH },
        encoding: 'utf8', timeout: 8_000,
      })
      assert.equal(run.status, code, run.stderr)
      assert.ok(fs.existsSync(path.join(root, 'stopped')))
    })
}
