import { app, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AppUpdater } from 'electron-updater'

type Adapter = Pick<AppUpdater, 'autoDownload' | 'autoInstallOnAppQuit' | 'allowDowngrade' | 'setFeedURL'
  | 'checkForUpdates' | 'downloadUpdate' | 'on'>
export interface UpdateOptions { enabled: boolean; feedURL: string }

// 只有安装包启用更新。端点来自构建配置，渲染层不能修改下载地址。
export async function checkUpdate(updater: Adapter, feedURL: string, confirm: (version: string) => Promise<boolean>) {
  const url = new URL(feedURL)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) {
    throw new Error('Expected HTTPS update endpoint')
  }
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.allowDowngrade = false
  updater.on('error', () => console.warn('Application update failed'))
  updater.setFeedURL({ provider: 'generic', url: url.href })
  const result = await updater.checkForUpdates()
  if (!result?.isUpdateAvailable || !(await confirm(result.updateInfo.version))) return
  // 先注册退出安装，再按正常顺序停掉 Python，避免安装器覆盖仍被占用的文件。
  updater.autoInstallOnAppQuit = true
  await updater.downloadUpdate()
  app.quit()
}

export async function initUpdater(options: UpdateOptions) {
  if (process.env.APP_ENABLE_UPDATES !== '1' || !options.enabled || !app.isPackaged ||
    !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return
  try {
    const { autoUpdater } = await import('electron-updater')
    await checkUpdate(autoUpdater, options.feedURL, async version => {
      const choice = await dialog.showMessageBox({
        type: 'question', message: '发现新版本 ' + version,
        detail: '请先保存工作。下载完成后将退出并安装更新。',
        buttons: ['稍后', '下载并安装'], cancelId: 0, defaultId: 0,
      })
      return choice.response === 1
    })
  } catch {
    console.warn('Could not check or install an application update')
  }
}
