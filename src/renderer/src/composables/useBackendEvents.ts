import { onMounted, onUnmounted, shallowRef } from 'vue'
import type { BackendEvent } from '../../../shared/bridge'

// 业务监听逐条处理事件，不从可能被 Vue 合并更新的显示列表反推业务状态。
export function useBackendEvent(listener: (message: BackendEvent) => void) {
  let unsubscribe: (() => void) | undefined
  onMounted(() => { unsubscribe = window.desktop.backend.onEvent(listener) })
  onUnmounted(() => unsubscribe?.())
}

export function useBackendEvents() {
  const events = shallowRef<BackendEvent[]>([])
  const recent: BackendEvent[] = []
  let frame: number | undefined

  useBackendEvent(message => {
    // 日志只在绘制前更新一次。重连后的 Python 可能从相同的序号重新计数。
    if (message.event === 'system.connected') recent.length = 0
    if (recent.length === 12) recent.pop()
    recent.unshift(message)
    if (frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      events.value = recent.slice()
    })
  })
  onUnmounted(() => {
    if (frame !== undefined) cancelAnimationFrame(frame)
  })
  return { events }
}

// 二进制帧和 JSON 事件走不同的订阅。按协议解析原始字节。skipped 表示主进程因渲染器积压合并的帧数。
export function useBinaryFrame(listener: (frame: Uint8Array, skipped: number) => void) {
  let unsubscribe: (() => void) | undefined
  onMounted(() => { unsubscribe = window.desktop.backend.onBinary(listener) })
  onUnmounted(() => unsubscribe?.())
}
