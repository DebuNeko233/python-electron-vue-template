import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDesktop } from 'electron-python-runtime/main'
import { initUpdater } from 'electron-python-runtime/update'
import appConfig from '../shared/app-config.json'
import { runPackagedSmokeTest, runParentExitSmokeTest } from './packaged-smoke'

const directory = path.dirname(fileURLToPath(import.meta.url))

startDesktop({
  project: 'sample_backend',
  developmentDataDirectory: '.python-electron-vue-sample',
  developmentUrl: process.env.ELECTRON_RENDERER_URL,
  renderer: path.join(directory, '../renderer/index.html'),
  preload: path.join(directory, '../preload/index.cjs'),
  crashReports: appConfig.crashReports,
  windows: {
    main: {
      width: appConfig.width, height: appConfig.height,
      permissions: ['openWindow', 'selectFile', 'openLogs', 'request', 'retry', 'events', 'binary'],
    },
    settings: { width: 680, height: 600, permissions: ['openLogs'] },
  },
  onReady: () => initUpdater(appConfig.updates),
  smoke: { release: runPackagedSmokeTest, parentExit: runParentExitSmokeTest },
})
