import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { BACK } from '../lib/prompt.mjs'
import { projectPlan, wizard } from '../lib/project-wizard.mjs'
import { configureProject, readProject } from '../lib/project.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop cli-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }))
  const target = path.join(cwd, 'Orbit Desk')
  const read = file => fs.readFileSync(path.join(target, file), 'utf8')
  function run(args, ok = true, from = cwd) {
    const cli = path.join(from === cwd ? root : from, 'scripts/project.mjs')
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: from, encoding: 'utf8', timeout: 15_000,
    })
    assert.equal(result.status, ok ? 0 : 1, result.stderr || result.stdout)
    return result.stdout
  }
  return { target, read, run }
}

test('scaffold ships a clean standalone project with consistent Python names', t => {
  const { target, read, run } = fixture(t)
  run(['create', 'Orbit Desk', '--backend', 'orbit_service_backend', '--product', '星河工具 Pro',
    '--app-id', 'cn.orbit.tools', '--python', '3.11', '--version', '1.2.3', '--width', '1280', '-y'])
  const config = JSON.parse(run(['show'], true, target))
  assert.deepEqual(config, { preset: 'minimal', name: 'orbit-desk', product: '星河工具 Pro', 'app-id': 'cn.orbit.tools',
    backend: 'orbit_service_backend', python: '3.11', version: '1.2.3', width: 1280, height: readProject(root).config.height,
    features: ['crash-reports'], 'update-url': '' })
  assert.match(read('backend/pyproject.toml'), /name = "orbit-service-backend"/)
  assert.match(read('backend/src/orbit_service_backend/__main__.py'), /orbit_service_backend.main:app/)
  assert.match(read('src/main/index.ts'), /orbit_service_backend/)
  assert.match(read('scripts/lib/compile-backend.py'), /PACKAGE = 'orbit_service_backend'/)
  assert.match(read('scripts/build.mjs'), /orbit_service_backend/)
  assert.match(read('.github/workflows/quality.yml'), /orbit_service_backend\/main.py/)
  assert.equal(read('.gitignore').replaceAll('\r\n', '\n'),
    fs.readFileSync(path.join(root, '.gitignore'), 'utf8').replaceAll('\r\n', '\n'))
  for (const file of ['.env', '.git', 'node_modules', '.tools', 'backend/.venv', 'backend/uv.lock',
    'backend/src/sample_backend', 'src/renderer/src/demo', 'src/main/demo-smoke.ts',
    'backend/src/orbit_service_backend/api/demo.py', 'backend/src/orbit_service_backend/services/demo_jobs.py',
    'backend/tests/test_demo.py', 'scripts/remove-demo.mjs', 'scripts/demo-files.json', 'build', 'out', 'dist', 'scripts/lib/template-files.json']) {
    assert.equal(fs.existsSync(path.join(target, file)), false, file)
  }
})

test('preview and configure preserve business files and unrelated metadata', t => {
  const { target, read, run } = fixture(t)
  run(['create', target, '--dry-run'])
  assert.equal(fs.existsSync(target), false)
  fs.mkdirSync(target)
  run(['create', target, '--yes'])
  const custom = path.join(target, 'src/renderer/src/App.vue')
  fs.writeFileSync(custom, 'custom work')
  const pkg = JSON.parse(read('package.json'))
  pkg.scripts.custom = 'echo custom'
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(pkg))
  const args = ['configure', '--product', '新名称', '--app-id', 'dev.new.app', '--height', '880',
    '--version', '1.0.0', '--python', '3.12.9']
  const before = run(['show'], true, target)
  run([...args, '--dry-run'], true, target)
  assert.equal(run(['show'], true, target), before)
  run([...args, '--yes'], true, target)
  const changed = JSON.parse(run(['show'], true, target))
  assert.equal(changed.product, '新名称')
  assert.equal(changed.height, 880)
  assert.equal(changed.python, '3.12.9')
  assert.equal(changed['app-id'], 'dev.new.app')
  assert.equal(changed.version, '1.0.0')
  assert.equal(JSON.parse(read('package.json')).scripts.custom, 'echo custom')
  assert.equal(read('src/renderer/src/App.vue'), 'custom work')
  assert.match(run([...args, '-y'], true, target), /未变化/)
  run(['create', target, '--yes'], false)
  run(['configure', target, '--backend', 'rename_backend'], false)
  assert.equal(read('src/renderer/src/App.vue'), 'custom work')
})

test('rejects invalid parameters without creating files', t => {
  const { target, run } = fixture(t)
  for (const [key, value] of [['name', '../bad'], ['product', 'CON'], ['product', 'a/b'],
    ['app-id', 'test\nname: x'], ['backend', '../bad_backend'], ['version', '1.0'],
    ['python', '3.8'], ['width', '799'], ['height', 'NaN'], ['unknown', 'abc'], ['preset', 'bad']]) {
    run(['create', target, '--' + key, value, '--yes'], false)
    assert.equal(fs.existsSync(target), false)
  }
})

test('rolls back earlier writes if a configuration file changed concurrently', t => {
  const { target, run, read } = fixture(t)
  run(['create', target, '--yes'])
  const project = readProject(target)
  const before = read('package.json')
  fs.appendFileSync(path.join(target, 'electron-builder.yml'), '# another edit\n')
  assert.throws(() => configureProject(target, project, {
    ...project.config, version: '2.0.0', product: 'New App',
  }, false), /配置已被修改/)
  assert.equal(read('package.json'), before)
  assert.match(read('electron-builder.yml'), /another edit/)
  assert.equal(read('src/shared/app-config.json'), project.files.get('src/shared/app-config.json'))
})

function removeDemo(target, ...args) {
  return spawnSync(process.execPath, ['scripts/remove-demo.mjs', ...args], {
    cwd: target, encoding: 'utf8', timeout: 15_000,
  })
}

test('demo removal previews, preserves business files and converges to the minimal preset', t => {
  const { target, run, read } = fixture(t)
  const config = ['--name', 'earth', '--backend', 'orbit_service_backend', '--yes']
  run(['create', target, '--preset', 'demo', ...config])
  assert.equal(JSON.parse(run(['show'], true, target)).preset, 'demo')
  const other = path.join(path.dirname(target), 'minimal')
  run(['create', other, '--preset', 'minimal', ...config])
  const demo = 'src/renderer/src/demo/Workspace.vue'
  const original = read(demo)
  assert.match(original, /TaskDemo/)
  assert.match(read('src/main/packaged-smoke.ts'), /checkDemo/)
  assert.match(read('backend/src/orbit_service_backend/main.py'), /demo_router/)
  for (const args of [[], ['--yes', '--dry-run']]) {
    const preview = removeDemo(target, ...args)
    assert.equal(preview.status, 0, preview.stderr)
    assert.match(preview.stdout, /仅预览/)
    assert.equal(read(demo), original)
  }
  const business = 'src/renderer/src/views/HomeView.vue'
  fs.appendFileSync(path.join(target, business), '<!-- Custom business code -->')
  const result = removeDemo(target, '--yes')
  assert.equal(result.status, 0, result.stderr)
  const backup = fs.readdirSync(path.dirname(target)).find(entry => entry.startsWith('Orbit Desk-demo-'))
  assert.ok(backup)
  assert.equal(fs.readFileSync(path.join(path.dirname(target), backup, demo), 'utf8'), original)
  assert.match(read(business), /Custom business code/)
  const list = dir => fs.readdirSync(dir, { recursive: true }).sort()
  assert.deepEqual(list(target), list(other))
  for (const entry of list(other)) {
    const file = path.join(other, entry)
    if (fs.statSync(file).isFile() && entry.split(path.sep).join('/') !== business) {
      assert.equal(read(entry), fs.readFileSync(file, 'utf8'), entry)
    }
  }
})

test('demo cleanup refuses edited examples and never touches added files', t => {
  const { target, run, read } = fixture(t)
  run(['create', target, '--preset', 'demo', '--yes'])
  const extra = 'src/renderer/src/demo/MyFeature.vue'
  const demo = 'src/main/demo-smoke.ts'
  const before = read(demo)
  fs.writeFileSync(path.join(target, extra), 'new code')
  fs.appendFileSync(path.join(target, demo), '// modified')
  const result = removeDemo(target, '--yes')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /已修改/)
  assert.match(read(demo), /modified/)
  assert.match(read('src/renderer/src/App.vue'), /demo\/Workspace/)
  fs.writeFileSync(path.join(target, demo), before)
  assert.equal(removeDemo(target, '--yes').status, 0)
  assert.equal(read(extra), 'new code')
})

test('upgrade previews, backs up complete packages, leaves business files intact and refuses local edits', async t => {
  const { target, read, run } = fixture(t)
  run(['create', 'Orbit Desk', '--yes'])
  const file = 'packages/electron-python-runtime/src/bridge.ts'
  const business = 'src/main/index.ts'
  const original = read(file)
  const old = original + '\n// from previous template\n'
  const { digest } = await import('../lib/demo-preset.mjs')
  const manifest = JSON.parse(read('framework.json'))
  manifest.hashes[file] = digest(old)
  fs.writeFileSync(path.join(target, 'framework.json'), JSON.stringify(manifest))
  fs.writeFileSync(path.join(target, file), old)
  fs.appendFileSync(path.join(target, business), '\n// customer\n')
  const args = ['upgrade', 'Orbit Desk']
  assert.match(run(args), /仅预览/)
  run([...args, '--dry-run', '--yes'])
  assert.equal(read(file), old)
  run([...args, '--yes'])
  assert.equal(read(file), original)
  assert.match(read(business), /customer/)
  const backup = fs.readdirSync(path.dirname(target)).find(name => name.startsWith('Orbit Desk-runtimes-'))
  assert.equal(read('../' + backup + '/' + file), old)
  assert.equal(read('../' + backup + '/packages/python-desktop-runtime/pyproject.toml'),
    read('packages/python-desktop-runtime/pyproject.toml'))
  assert.match(run(args), /已是当前版本/)
  fs.appendFileSync(path.join(target, file), '// locally edited')
  run([...args, '--yes'], false)
  assert.match(read(file), /locally edited/)
})

test('a single package upgrade does not replace an independently managed sibling', async t => {
  const { target, read, run } = fixture(t)
  run(['create', 'Orbit Desk', '-y'])
  const file = 'packages/python-desktop-runtime/README.md'
  const other = 'packages/electron-python-runtime/src/bridge.ts'
  const original = read(file)
  const { digest } = await import('../lib/demo-preset.mjs')
  const manifest = JSON.parse(read('framework.json'))
  fs.appendFileSync(path.join(target, other), '\n// maintained separately')
  fs.writeFileSync(path.join(target, file), 'previous')
  manifest.hashes[file] = digest('previous')
  fs.writeFileSync(path.join(target, 'framework.json'), JSON.stringify(manifest))
  run(['upgrade', target, '--module', 'invalid', '-y'], false)
  run(['upgrade', target, '--module', 'python', '-y'])
  assert.equal(read(file), original)
  assert.match(read(other), /maintained separately/)
  run(['upgrade', target, '--module', 'electron', '-y'], false)
})

test('upgrade restores both modules after an interrupted second replacement', async t => {
  const { target, read, run } = fixture(t)
  run(['create', target, '--yes'])
  const { upgrade } = await import('../../packages/create-python-electron-vue/upgrade.mjs')
  const { digest } = await import('../lib/demo-preset.mjs')
  const manifest = JSON.parse(read('framework.json'))
  const first = 'packages/electron-python-runtime/README.md'
  const second = 'packages/python-desktop-runtime/README.md'
  for (const file of [first, second]) {
    fs.writeFileSync(path.join(target, file), 'original ' + file)
    manifest.hashes[file] = digest(read(file))
  }
  fs.writeFileSync(path.join(target, 'framework.json'), JSON.stringify(manifest))
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (source, to) => {
    if (source.endsWith(path.join('incoming', 'packages', 'python-desktop-runtime'))) {
      throw new Error('simulated rename error')
    }
    return rename(source, to)
  })
  assert.throws(() => upgrade(target, true), /simulated rename error/)
  assert.equal(read(first), 'original ' + first)
  assert.equal(read(second), 'original ' + second)
  assert.equal(read('framework.json'), JSON.stringify(manifest))
})

test('feature selection follows a renamed backend and survives demo removal', t => {
  const { target, read, run } = fixture(t)
  const show = () => JSON.parse(run(['show'], true, target))
  const switches = () => read('backend/src/orbit_backend/desktop_features.py')
  const app = () => JSON.parse(read('src/shared/app-config.json'))
  const result = run(['create', target, '--preset', 'demo', '--features', 'accounts', '--backend', 'orbit_backend', '-y'])
  assert.match(result, /pnpm account:add developer/)
  assert.match(read('README.md'), /pnpm account:add developer/)
  assert.deepEqual(show().features, ['sqlite', 'accounts'])
  assert.match(switches(), /^STORAGE = True$/m)
  assert.match(switches(), /^ACCOUNTS = True$/m)
  assert.equal(app().crashReports, false)
  const entry = read('backend/src/orbit_backend/main.py')
  run(['configure', '--product', '星河工具', '-y'], true, target)
  assert.match(run(['configure', '--features', 'none', '--dry-run'], true, target), /无需登录/)
  assert.deepEqual(show().features, ['sqlite', 'accounts'])
  run(['configure', '--features', 'sqlite,crash-reports', '-y'], true, target)
  assert.match(switches(), /^STORAGE = True$/m)
  assert.match(switches(), /^ACCOUNTS = False$/m)
  assert.equal(app().crashReports, true)
  assert.equal(read('backend/src/orbit_backend/main.py'), entry)
  const removed = removeDemo(target, '--yes')
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(show().preset, 'minimal')
  assert.deepEqual(show().features, ['sqlite', 'crash-reports'])
  run(['configure', '--features', 'none', '-y'], true, target)
  assert.match(switches(), /^STORAGE = False$/m)
  assert.deepEqual(show().features, [])
  assert.match(run(['configure', '--features', 'accounts', '-y'], true, target), /pnpm account:add developer/)
})

test('validates feature names and update settings before writing', t => {
  const { target, run, read } = fixture(t)
  const feed = 'https://updates.example.invalid/app/'
  for (const args of [
    ['unknown'], [''], ['none,sqlite'], ['updates'], ['sqlite', '--update-url', feed],
    ['updates', '--update-url', 'http://example.invalid/'],
    ['updates', '--update-url', 'https://user:pass@example.invalid/'],
    ['updates', '--update-url', feed + '?token=test'],
  ]) {
    run(['create', target, '--features', ...args, '-y'], false)
    assert.equal(fs.existsSync(target), false)
  }
  run(['create', target, '--features', 'updates', '--update-url', feed, '-y'])
  assert.doesNotMatch(read('README.md'), /{{setup}}|pnpm account:add/)
  assert.deepEqual(JSON.parse(read('src/shared/app-config.json')).updates, { enabled: true, feedURL: feed })
  assert.equal(JSON.parse(run(['show', target]))['update-url'], feed)
  run(['configure', target, '--features', 'none', '-y'])
  assert.equal(JSON.parse(read('src/shared/app-config.json')).updates.enabled, false)
})

test('Chinese directories preserve display names and get distinct development data directories', t => {
  const { target, run } = fixture(t)
  const current = readProject(root).config
  const plan = basename => projectPlan(current, path.join(target, basename), true, {}).config
  assert.equal(plan('星河工具').product, '星河工具')
  assert.equal(plan('com-1').product, 'Com1 App')
  assert.notEqual(plan('星河工具').name, plan('星河工作室').name)
  assert.match(run(['create', path.join(target, '星河工具'), '--dry-run']), /应用显示名\s+星河工具/)
  assert.equal(fs.existsSync(target), false)
})

test('wizard goes back, edits the review and preserves explicit backend names', async () => {
  const current = readProject(root).config
  for (const values of [{}, { backend: 'explicit_backend' }]) {
    const target = '星河工具'
    const plan = projectPlan(current, target, true, values)
    const steps = [
      ['选择项目类型', 'demo'], ['应用显示名', BACK],
      ['选择项目类型', 'minimal'], ['应用显示名', '星河工具 Pro'],
      ['选择功能', ['sqlite', 'accounts']], ['确认项目，或选择一项修改', 'name'],
      ['项目包名', 'galaxy-tool'], ['确认项目，或选择一项修改', 'width'],
      ['窗口宽度', '1280'], ['确认项目，或选择一项修改', 'confirm'],
    ]
    function answer({ title }) {
      const [expected, result] = steps.shift()
      assert.equal(title, expected)
      return result
    }
    const result = await wizard({ text: answer, select: answer, multi: answer }, plan,
      { create: true, current, values, target })
    assert.equal(steps.length, 0)
    assert.equal(result.preset, 'minimal')
    assert.equal(result.config.product, '星河工具 Pro')
    assert.equal(result.config.width, 1280)
    assert.equal(result.config['app-id'], 'com.example.galaxy-tool')
    assert.equal(result.config.backend, values.backend ?? 'galaxy_tool_backend')
    assert.deepEqual(result.config.features, ['sqlite', 'accounts'])
  }
})

test('leaving the update address returns to feature selection without saving a partial plan', async () => {
  const current = readProject(root).config
  const values = { features: 'updates' }
  const plan = projectPlan(current, root, false, values)
  const selections = [['updates'], ['sqlite']]
  const result = await wizard({
    multi: ({ initial }) => {
      assert.deepEqual(initial, ['updates'])
      return selections.shift()
    },
    text: () => BACK,
    select: () => 'confirm',
  }, plan, { create: false, current, values, target: root })
  assert.deepEqual(result.config.features, ['sqlite'])
  assert.equal(result.config['update-url'], '')
})
