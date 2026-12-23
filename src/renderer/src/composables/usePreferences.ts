import { ref } from 'vue'

export type Language = 'zh-CN' | 'en'
export type Theme = 'system' | 'light' | 'dark'
export const language = ref<Language>('zh-CN')
export const theme = ref<Theme>('system')
export const persistent = ref(true)

// 组件调用时读取响应式语言。业务模块可以使用自己的词表，精简版不会导入示例词条。
export function defineMessages<const T extends Record<string, readonly [string, string]>>(dictionary: T) {
  return (key: keyof T): string => dictionary[key][language.value === 'en' ? 1 : 0]
}

let keys: { language: string; theme: string }

function load(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    persistent.value = false
    return null
  }
}

function sync(key: string | null) {
  if (!key || key === keys.language) {
    language.value = load(keys.language) === 'en' ? 'en' : 'zh-CN'
    document.documentElement.lang = language.value
  }
  if (!key || key === keys.theme) {
    const value = load(keys.theme)
    theme.value = value === 'light' || value === 'dark' ? value : 'system'
    document.documentElement.dataset.theme = theme.value
  }
}

export function installPreferences(projectName: string) {
  // 多个开发项目可能复用同一个本地地址。使用项目标识隔离偏好。
  const prefix = projectName + '.ui.v1.'
  keys = { language: prefix + 'language', theme: prefix + 'theme' }
  sync(null)
  // storage 只通知其他同源窗口。此处只读取，避免窗口之间反复写入。
  const receive = (event: StorageEvent) => sync(event.key)
  window.addEventListener('storage', receive)
  return () => window.removeEventListener('storage', receive)
}

function save(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 存储受限时允许用户在当前窗口继续切换语言和主题。
    persistent.value = false
  }
}

export function setLanguage(value: Language) {
  language.value = value
  document.documentElement.lang = value
  save(keys.language, value)
}

export function setTheme(value: Theme) {
  theme.value = value
  document.documentElement.dataset.theme = value
  save(keys.theme, value)
}

export const t = defineMessages({
  settings: ['设置', 'Settings'],
  appearance: ['外观', 'Appearance'],
  language: ['语言', 'Language'],
  light: ['浅色', 'Light'],
  dark: ['深色', 'Dark'],
  system: ['跟随系统', 'System'],
  temporary: ['本地存储不可用，本次设置只在当前窗口生效。', 'Storage unavailable. These changes only apply to this window.'],
  connection: ['连接状态', 'Connection status'],
  checking: ['检查中', 'Checking'],
  ready: ['就绪', 'Ready'],
  starting: ['启动中', 'Starting'],
  stopping: ['停止中', 'Stopping'],
  stopped: ['已停止', 'Stopped'],
  external: ['独立进程', 'External'],
  running: ['运行中', 'Running'],
  failed: ['启动失败', 'Failed'],
  offline: ['离线', 'Offline'],
  connecting: ['连接中', 'Connecting'],
  connected: ['在线', 'Connected'],
  reconnecting: ['重连中', 'Reconnecting'],
  retry: ['重新连接', 'Retry'],
  diagnostics: ['诊断信息', 'Diagnostics'],
  noDiagnostics: ['无法读取后端状态，请重新打开窗口。', 'Unable to read backend status. Reopen this window.'],
  offlineHint: ['请检查 Python 终端或应用日志。', 'Check the Python terminal or application logs.'],
  streamInterrupted: ['实时事件已中断，界面数据可能过期。', 'Live events interrupted. Displayed data may be stale.'],
  openSettingsFailed: ['无法打开设置窗口。', 'Could not open settings.'],
  logs: ['应用日志', 'Application logs'],
  electronLogs: ['打开前端日志', 'Open Electron logs'],
  pythonLogs: ['打开后端日志', 'Open Python logs'],
  logError: ['无法打开日志目录。', 'Could not open the log directory.'],
  close: ['关闭', 'Close'],
  closeError: ['无法关闭窗口。', 'Could not close this window.'],
  username: ['用户名', 'Username'],
  password: ['密码', 'Password'],
  signIn: ['登录', 'Sign in'],
  signOut: ['退出登录', 'Sign out'],
  signOutFailed: ['退出登录失败。', 'Could not sign out.'],
  loginError: ['登录失败，请检查凭据和连接。', 'Sign-in failed. Check your credentials and connection.'],
  loginWait: ['尝试次数过多，请稍后再试。', 'Too many attempts. Try again later.'],
})
