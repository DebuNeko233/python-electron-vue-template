/** 在目标系统中装配独立 CPython，编译业务模块并校验交付产物。 */
import { copyPosixRuntime, verifyPosixRuntime } from './lib/posix-runtime.mjs'
import { stageAssets, checkAssets, promoteInstallers } from './lib/desktop-resources.mjs'
import appConfig from '../src/shared/app-config.json' with { type: 'json' }
import { createHash } from 'node:crypto'
import { acquireBuildLock } from './lib/build-lock.mjs'
import { runtimeManifest, stageManifest, checkManifest } from './lib/runtime-manifest.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveProcessCommand } from './lib/process-command.mjs'
import { ensureUv } from './uv-bootstrap.mjs'
import { ensureElectron } from './ensure-electron.mjs'
import { inspectManagedRuntime, ensureRuntimeDll, basePythonEnvironment } from './lib/runtime-copy.mjs'

// 以脚本自身定位仓库根目录，不受调用它的终端当前目录影响。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const backend = path.join(root, 'backend')
const buildRoot = path.join(root, 'build')
// 直接组装 electron-builder 使用的资源目录。Windows 可能在 Python 退出后
// 短暂锁定 DLL，避免再对整个运行时目录执行 rename。
const finalBackend = path.join(buildRoot, 'backend')
const runtime = path.join(finalBackend, 'runtime')
const pythonVersion = fs.readFileSync(path.join(backend, '.python-version'), 'utf8').trim()
// uv 可以来自系统 PATH，也可以来自本地自动引导的 .tools/ 缓存。
let uv
const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
const desktopRuntime = path.join(root, 'packages/python-desktop-runtime')

function run(command, args, options = {}) {
  console.log('[build]', command, ...args)
  // Windows 的 pnpm/npm 是 .cmd 启动器，需要特别处理；uv/Python 直接执行。
  const processCommand = resolveProcessCommand(command === 'uv' ? uv : command, args)
  const result = spawnSync(processCommand.command, processCommand.args, {
    cwd: root,
    stdio: 'inherit',
    shell: false,
    env: command === 'uv' ? env : process.env,
    ...options,
  })
  // 任一步骤失败即中断，防止把不完整的环境当成构建成功。
  if (result.error || result.status !== 0) {
    throw new Error(command + ' failed: ' + (result.error?.message ?? result.status))
  }
}

/**
 * Locate the Python version uv already installed on this computer.
 * This lookup is offline and ignores the project's disposable .venv.
 */
function findManagedPython() {
  const result = spawnSync(
    uv,
    // --no-project 并不排除已激活或当前目录的虚拟环境；必须同时使用 --system。
    ['python', 'find', '--system', '--managed-python', '--no-project', '--no-python-downloads', pythonVersion],
    { cwd: root, env: basePythonEnvironment(), encoding: 'utf8', shell: false },
  )
  if (result.error) throw new Error('uv is required: ' + result.error.message)
  if (result.status !== 0) return null

  const executable = fs.realpathSync(result.stdout.trim())
  if (windows && path.basename(executable).toLowerCase() !== 'python.exe') {
    throw new Error('uv returned an unexpected Python executable: ' + executable)
  }
  return executable
}

/**
 * Install into uv's persistent user-level Python directory only once.
 * Copy the interpreter from there into build/, so installing dependencies
 * for the release cannot modify the cached original.
 */
function preparePythonRuntime() {
  let sourcePython = findManagedPython()
  if (!sourcePython) {
    console.log('[build] Python ' + pythonVersion + ' is not cached; installing it once with uv.')
    run('uv', ['python', 'install', pythonVersion])
    sourcePython = findManagedPython()
  }
  if (!sourcePython) throw new Error('uv could not find Python ' + pythonVersion)

  console.log('[build] uv selected Python:', sourcePython)
  if (!windows) return copyPosixRuntime(sourcePython, runtime, pythonVersion)
  const source = inspectManagedRuntime(sourcePython, pythonVersion)
  console.log('[build] Reusing local Python:', source.root)
  console.log('[build] Actual CPython DLL:', source.dll)
  // 从解释器真实的 base_prefix 复制，而不是从可能为启动器的路径猜测。
  fs.cpSync(source.root, runtime, {
    recursive: true,
    dereference: true,
    force: true,
  })

  const packagedPython = path.join(runtime, 'python.exe')
  if (!fs.existsSync(packagedPython)) {
    throw new Error('The copied Python runtime has no python.exe')
  }
  ensureRuntimeDll(source, runtime, 'initial copy')
  return { python: packagedPython, source, site: path.join('Lib', 'site-packages') }
}

const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || !['--plain', '--full', '--release'].includes(args[0]))) {
  throw new Error('Usage: node scripts/build.mjs [--plain | --full | --release]')
}
// 默认及 --full 都构建正式版，只有 --plain 保留应用源码。
const hardened = args[0] !== '--plain'
const candidate = path.join(buildRoot, 'native-cache.next')
const installer = args[0] === '--release'
const target = installer ? 'release' : hardened ? 'hardened' : 'plain'
const archSuffix = process.arch === 'arm64' ? '-arm64' : ''
const folder = windows ? 'win-unpacked' : mac ? 'mac' + archSuffix : 'linux' + archSuffix + '-unpacked'
const installers = path.join(root, 'dist', 'installers')
const outputRoot = path.join(root, 'dist', installer ? '.installers-' + process.pid : hardened ? '' : 'plain')
const output = path.join(outputRoot, folder)
const resources = mac ? path.join(output, appConfig.productName + '.app', 'Contents', 'Resources')
  : path.join(output, 'resources')
const releaseBackend = path.join(resources, 'backend')
const cleanup = { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }
const reference = path.join(buildRoot, 'openapi-reference.json')

function compileBackend(python, site) {
  run(python, ['-IB', 'scripts/lib/check-backend.py', 'reference', site, reference])
  // 旧的未验收产物不能被下一次构建发布，即使命中缓存也要先清理。
  fs.rmSync(candidate, cleanup)
  const mode = args[0] === '--full' ? 'rebuild' : 'compile'
  run(python, ['-IB', 'scripts/lib/compile-backend.py', mode, site, uv], {
    env: { ...basePythonEnvironment(), UV_LINK_MODE: 'copy' },
  })
}

function verifyNative(python, site) {
  run(python, ['-IB', 'scripts/lib/compile-backend.py', 'audit', site])
  run(python, ['-IB', 'scripts/lib/check-backend.py', 'compare', site, reference])
  const binary = fs.readdirSync(site).find(name => /^sample_backend(?:\..+)?\.(?:pyd|so)$/i.test(name))
  if (!binary) throw new Error('Missing native backend')
  return createHash('sha256').update(fs.readFileSync(path.join(site, binary))).digest('hex')
}

if (!['win32', 'linux', 'darwin'].includes(process.platform) ||
    !(windows ? ['x64'] : ['x64', 'arm64']).includes(process.arch)) {
  throw new Error('Build on Windows x64, macOS or Linux x64/arm64')
}

function verifyRuntime(folder, expected) {
  if (windows) run(process.execPath, ['scripts/verify-runtime.mjs', folder])
  else verifyPosixRuntime(folder, JSON.parse(expected))
}

// 正式运行时使用独立副本，避免依赖和开发机 uv 缓存之间的硬链接。
const env = { ...basePythonEnvironment(), UV_LINK_MODE: 'copy' }

// 必须在清理之前取得锁。竞争失败的进程也不能进入 catch 清理已有输出。
let packaging = false
const release = await acquireBuildLock(root)
try {
  if (!hardened) console.warn('[build] 普通测试包包含应用源码，请勿作为正式版分发。')
  // Electron 42+ no longer downloads itself at pnpm install time.
  ensureElectron()
  uv = await ensureUv()
  // 仅加固构建需要开发环境的编译器。普通包直接由下方 uv export 解析生产依赖。
  if (hardened) run('uv', ['sync', '--project', backend, '--group', 'dev'])
  // 仅清理生成目录；短暂的 Windows 文件占用由 Node 的有限重试处理。
  // 删除失败立即中止，绝不将新运行时覆盖到旧的半完整目录。
  fs.mkdirSync(buildRoot, { recursive: true })
  fs.rmSync(finalBackend, cleanup)
  fs.mkdirSync(finalBackend, { recursive: true })
  const { python, source, site: relativeSite } = preparePythonRuntime()
  const assets = stageAssets(root, finalBackend)

  const requirements = path.join(finalBackend, 'requirements.txt')
  // 导出生产依赖但不导出 pytest 等开发依赖；业务包稍后单独安装。
  run('uv', [
    'export', '--project', backend, '--no-dev', '--no-emit-project', '--quiet',
    '--no-emit-package', 'python-desktop-runtime', '--format', 'requirements-txt', '--output-file', requirements,
  ])
  // This interpreter is a fresh, project-owned copy inside build/, never a system Python.
  // uv marks managed CPython externally managed, so explicit permission is required here.
  run('uv', ['pip', 'sync', '--python', python, '--system', '--break-system-packages', requirements])
  // 第三方依赖已同步，显式安装运行时和业务包，避免可编辑依赖泄漏开发路径。
  run('uv', ['pip', 'install', '--python', python, '--system', '--break-system-packages', '--no-deps', desktopRuntime, backend])
  if (windows) ensureRuntimeDll(source, runtime, 'after dependency install')
  // 隔离模式验证发行环境可以独立导入，避免开发机路径掩盖缺包问题。
  run(python, ['-IB', '-c', 'import fastapi, uvicorn, loguru, sample_backend; print("Backend import passed")'])

  const site = path.join(runtime, relativeSite)
  if (hardened) {
    compileBackend(python, site)
    fs.rmSync(requirements)
    // 独立解释器和第三方 wheel 偶尔附带调试符号，仅清理 build 内的副本。
    for (const file of fs.readdirSync(runtime, { recursive: true })) {
      if (/\.(?:pdb|ilk|obj|map)$/i.test(file)) fs.rmSync(path.join(runtime, file))
    }
  }
  // 不移动已执行过的 Python 目录，避免 Windows EPERM。
  const manifest = windows
    ? runtimeManifest(finalBackend, python, ensureRuntimeDll(source, runtime, 'final backend'), pythonVersion)
    : JSON.stringify({
        python: path.relative(finalBackend, python),
        python_version: pythonVersion,
        backend_package: 'sample_backend'
      }, null, 2) + '\n'
  await stageManifest(finalBackend, manifest)
  // 打包前后均用隔离的搜索路径验证实际加载的解释器、DLL 和应用。
  verifyRuntime(finalBackend, manifest)
  // pnpm/npm 的 exec 参数略有不同；统一执行类型检查、前端编译和打包。
  const isPnpm = (process.env.npm_config_user_agent ?? '').startsWith('pnpm/')
  const packageManager = isPnpm ? 'pnpm' : 'npm'
  const prefix = isPnpm ? ['exec'] : ['exec', '--']
  run(packageManager, ['run', 'typecheck'])
  const digest = hardened ? verifyNative(python, site) : null
  const viteEnv = { ...process.env, APP_HARDEN_BUILD: hardened ? '1' : '0',
    APP_ENABLE_UPDATES: installer && appConfig.updates.enabled ? '1' : '0' }
  run(packageManager, [...prefix, 'electron-vite', 'build'], { env: viteEnv })
  let hashes
  if (hardened) {
    const { protectEntrypoints } = await import('./lib/protect-electron.mjs')
    hashes = protectEntrypoints(root)
  }
  await stageManifest(finalBackend, manifest)
  if (installer) {
    fs.mkdirSync(path.dirname(installers), { recursive: true })
    fs.mkdirSync(outputRoot)
  } else fs.rmSync(output, cleanup)
  packaging = true
  run(packageManager, [...prefix, 'electron-builder', windows ? '--win' : mac ? '--mac' : '--linux',
    ...(installer ? [] : ['--dir']), '--' + process.arch, '--publish', 'never', '--config', 'scripts/desktop.cjs'],
    { env: { ...process.env, DESKTOP_TARGET: target, DESKTOP_OUTPUT: outputRoot } })
  await checkManifest(releaseBackend, manifest)
  const bundled = path.join(releaseBackend, 'runtime')
  const packagedSite = path.join(bundled, relativeSite)
  const executable = path.join(releaseBackend, JSON.parse(manifest).python)
  checkAssets(root, releaseBackend, assets)
  if (hardened) {
    const { auditElectron, checkTree } = await import('./lib/release-audit.mjs')
    if (windows) {
      checkTree(output)
      await auditElectron(output, hashes)
    }
    // macOS 签名会写入 Mach-O，仍需校验扩展布局、导入和 OpenAPI。
    if (verifyNative(executable, packagedSite) !== digest && !mac) throw new Error('Backend changed during packaging')
  }
  verifyRuntime(releaseBackend, manifest)
  if (hardened) {
    run(process.execPath, ['scripts/smoke/backend.mjs', releaseBackend])
    run(process.execPath, ['scripts/smoke/electron.mjs', output])
    run(executable, ['-IB', 'scripts/lib/compile-backend.py', 'audit', packagedSite])
    // 仅发布已通过最终包验证的扩展；缓存失败不影响已验收的软件。
    if (fs.existsSync(candidate)) {
      try {
        const cache = path.join(buildRoot, 'native-cache')
        fs.rmSync(cache, cleanup)
        await fs.promises.rename(candidate, cache)
        console.log('[build] Native cache updated')
      } catch (error) {
        console.warn('[build] Native cache unavailable:', error.message)
      }
    }
  }
  if (installer) promoteInstallers(outputRoot, installers)
  console.log('[build] Verified', target, installer ? installers : output)
} catch (error) {
  console.error('[build] Failed:', error)
  process.exitCode = 1
  if (packaging) fs.rmSync(installer ? outputRoot : output, cleanup)
} finally {
  release()
}
