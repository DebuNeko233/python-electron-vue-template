/** Preload IPC wrappers. Only expose trusted desktop operations. */

import type { BackendState, LogTarget } from '../../../shared/bridge'

// 用于展示操作的可用状态，真正的权限检查在主进程执行。
export function allowsDesktop(state: BackendState, grant: 'desktop.logs' | 'desktop.files'): boolean {
  return state.http === 'ready' && (!state.accounts || (!!state.account && state.permissions.includes(grant)))
}

export function selectFile(): Promise<string | null> {
  return window.desktop.system.selectFile()
}

export function openLogDirectory(target: LogTarget = 'python'): Promise<void> {
  return window.desktop.system.openLogs(target)
}
