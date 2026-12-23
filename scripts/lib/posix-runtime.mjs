import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { basePythonEnvironment, containedRelative } from './runtime-copy.mjs'

function inspect(executable) {
  return JSON.parse(execFileSync(executable, ['-IB', '-c', [
    'import json, sys, os, sysconfig',
    'assert sys.prefix == sys.base_prefix',
    'print(json.dumps([os.path.realpath(sys.prefix), sysconfig.get_path("purelib"), ".".join(map(str,sys.version_info[:3]))]))',
  ].join('\n')], { encoding: 'utf8', env: basePythonEnvironment() }))
}

export function copyPosixRuntime(executable, runtime, version) {
  const [base, , actual] = inspect(executable)
  if (actual !== version && !actual.startsWith(version + '.')) throw new Error('Wrong Python version')
  const relative = containedRelative(base, executable)
  // 保留解释器和共享库的相对链接，拒绝指回开发机的外部目标。
  fs.cpSync(base, runtime, { recursive: true, verbatimSymlinks: true, filter: source => {
    if (fs.lstatSync(source).isSymbolicLink()) {
      const link = fs.readlinkSync(source)
      if (path.isAbsolute(link)) throw new Error('Absolute Python symlink: ' + source)
      containedRelative(base, fs.realpathSync(source))
    }
    return true
  } })
  const python = path.join(runtime, relative)
  const [prefix, site] = inspect(python)
  if (prefix !== fs.realpathSync(runtime)) throw new Error('Python runtime is not relocatable')
  return { python, site: containedRelative(prefix, fs.realpathSync(site)) }
}

export function verifyPosixRuntime(root, manifest) {
  const python = path.join(root, manifest.python)
  const [base, , actual] = inspect(python)
  if (base !== fs.realpathSync(path.join(root, 'runtime')) ||
    (actual !== manifest.python_version && !actual.startsWith(manifest.python_version + '.'))) {
    throw new Error('Packaged Python does not match manifest')
  }
  execFileSync(python, ['-IB', '-c', `
import sys, pathlib, importlib.util
import fastapi, uvicorn, python_desktop_runtime, sample_backend
from sample_backend.main import app
assert '/api/health' in app.openapi()['paths']
assert importlib.util.find_spec('nuitka') is None
for module in (fastapi, uvicorn, python_desktop_runtime, sample_backend):
    assert pathlib.Path(module.__file__).resolve().is_relative_to(pathlib.Path(sys.prefix).resolve())
`], { env: basePythonEnvironment(), stdio: 'inherit' })
}
