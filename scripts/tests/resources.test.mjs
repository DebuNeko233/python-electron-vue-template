import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stageAssets, checkAssets, promoteInstallers } from '../lib/desktop-resources.mjs'

test('only listed resources are copied and checked in the packaged application', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-resources-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const output = path.join(root, 'output')
  const config = assets => fs.writeFileSync(path.join(root, 'desktop-resources.json'), JSON.stringify({ assets }))
  fs.mkdirSync(path.join(root, 'assets/models'), { recursive: true })
  fs.writeFileSync(path.join(root, 'assets/models/model.onnx'), 'model')
  fs.writeFileSync(path.join(root, 'assets/secret.key'), 'secret')
  for (const name of ['../desktop-resources.json', '/models/model.onnx', 'secret.key', 'models']) {
    config([name])
    assert.throws(() => stageAssets(root, output))
  }
  config(['models/model.onnx'])
  const assets = stageAssets(root, output)
  assert.ok(!fs.existsSync(path.join(output, 'assets/secret.key')))
  checkAssets(root, output, assets)
  fs.writeFileSync(path.join(output, 'assets/models/model.onnx'), 'tampered')
  assert.throws(() => checkAssets(root, output, assets), /mismatch/)
})

test('promoting installers replaces old metadata together or restores the last release', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-release-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const staging = path.join(root, 'next')
  const destination = path.join(root, 'installers')
  fs.mkdirSync(destination)
  fs.writeFileSync(path.join(destination, 'latest.yml'), 'old')
  assert.throws(() => promoteInstallers(staging, destination))
  assert.equal(fs.readFileSync(path.join(destination, 'latest.yml'), 'utf8'), 'old')
  fs.mkdirSync(staging)
  fs.writeFileSync(path.join(staging, 'app.dmg'), 'new')
  promoteInstallers(staging, destination)
  assert.deepEqual(fs.readdirSync(destination), ['app.dmg'])
})
