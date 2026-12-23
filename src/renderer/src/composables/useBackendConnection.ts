import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { BackendState } from '../../../shared/bridge'

export function useBackendConnection() {
  const state = shallowRef<BackendState | null>(null)
  // 首次健康检查之前尚不知道项目是否要求登录，期间不挂载业务组件。
  const verified = ref(false)
  const diagnostic = ref('')
  const unavailable = ref(false)
  const retrying = ref(false)
  const backend = window.desktop.backend
  let unsubscribe: (() => void) | undefined
  let revision = 0

  // 快照与诊断都是异步请求。只采用最新一次通知对应的响应。
  async function update(next: BackendState): Promise<void> {
    const current = ++revision
    if (next.http === 'ready') verified.value = true
    state.value = next
    unavailable.value = false
    diagnostic.value = ''
    if (next.status !== 'offline' && next.status !== 'failed') return
    const message = await backend.diagnostics().catch(() => '')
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
    unsubscribe = backend.onState(update)
    try {
      const initial = await backend.state()
      if (current === revision) await update(initial)
    } catch {
      if (current === revision) unavailable.value = true
    }
  })
  onUnmounted(() => {
    revision++
    unsubscribe?.()
  })
  return { state, verified, diagnostic, retrying, retry, unavailable }
}
