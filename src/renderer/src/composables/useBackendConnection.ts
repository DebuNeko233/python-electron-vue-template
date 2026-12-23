import { onMounted, onUnmounted, ref } from 'vue'
import type { BackendStatus } from '../../../shared/bridge'

export function useBackendConnection() {
  const status = ref<BackendStatus>('starting')
  const diagnostic = ref('')
  const retrying = ref(false)
  const backend = window.desktop.backend
  let unsubscribe: (() => void) | undefined
  let revision = 0

  // 快照与诊断都是异步请求。只采用最新一次状态通知对应的响应。
  async function update(next: BackendStatus): Promise<void> {
    const current = ++revision
    status.value = next
    diagnostic.value = ''
    if (next !== 'offline' && next !== 'failed') return
    const message = await backend.diagnostics().catch(() => '无法读取后端诊断信息')
    if (current === revision) diagnostic.value = message
  }

  async function retry(): Promise<void> {
    if (retrying.value) return
    retrying.value = true
    const current = ++revision
    diagnostic.value = ''
    try {
      await backend.retry()
    } catch (error) {
      if (current === revision) diagnostic.value = String(error)
    } finally {
      retrying.value = false
    }
  }

  onMounted(async () => {
    const current = revision
    unsubscribe = backend.onStatus(update)
    const initial = await backend.status().catch(() => 'failed' as const)
    if (current === revision) await update(initial)
  })
  onUnmounted(() => {
    revision++
    unsubscribe?.()
  })
  return { status, diagnostic, retrying, retry }
}
