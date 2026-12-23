<script setup lang="ts">
import { ref, watch } from 'vue'
import { useBackendEvent } from '../composables/useBackendEvents'
import { cancelDemoTask, getDemoTask, startDemoTask, type DemoTaskStatus } from './backend-api'

const props = defineProps<{ ready: boolean }>()

const taskId = ref('')
const progress = ref(0)
const status = ref<DemoTaskStatus | 'idle' | 'missing'>('idle')
const error = ref('')
const busy = ref(false)
let revision = 0

const labels: Record<DemoTaskStatus | 'idle' | 'missing', string> = {
  idle: '尚未开始',
  running: '进行中',
  completed: '已完成',
  cancelled: '已取消',
  missing: '旧任务不存在（后端可能已经重启）',
}

async function refresh(): Promise<void> {
  if (!taskId.value || !props.ready) return
  const current = ++revision
  try {
    const job = await getDemoTask(taskId.value)
    // 等 HTTP 返回时用户可能已开启另一个任务，旧请求不能覆盖新任务状态。
    if (current !== revision) return
    error.value = ''
    status.value = job.status
    progress.value = job.progress
  } catch (caught) {
    if (current !== revision) return
    if (String(caught).includes('TASK_NOT_FOUND')) status.value = 'missing'
    else error.value = '无法刷新任务进度，请检查后端连接。'
  }
}

// 后端重新连接后通过 HTTP 恢复权威状态；WebSocket 不保存历史消息。
watch(() => props.ready, (ready) => {
  if (!ready) revision++
})

useBackendEvent((message) => {
  // 每次 WebSocket 握手只补查一次，避免 ready 通知再发出重复请求。
  if (message.event === 'system.connected') {
    void refresh()
    return
  }
  // 多任务共享事件流，只处理当前组件正在展示的任务。
  if (!taskId.value || message.data.task_id !== taskId.value) return
  revision++
  if (message.event === 'task.progress') {
    progress.value = Number(message.data.progress ?? 0)
    status.value = 'running'
  }
  if (message.event === 'task.completed') {
    status.value = 'completed'
    progress.value = 100
  }
  if (message.event === 'task.cancelled') status.value = 'cancelled'
})

async function start(): Promise<void> {
  if (!props.ready || busy.value || status.value === 'running') return
  busy.value = true
  error.value = ''
  try {
    const result = await startDemoTask()
    revision++
    taskId.value = result.task_id
    status.value = 'running'
    progress.value = 0
    await refresh()
  } catch (caught) {
    error.value = String(caught)
  } finally {
    busy.value = false
  }
}

async function cancel(): Promise<void> {
  if (!taskId.value || status.value !== 'running' || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const job = await cancelDemoTask(taskId.value)
    revision++
    error.value = ''
    status.value = job.status
    progress.value = job.progress
  } catch (caught) {
    error.value = String(caught)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section id="tasks" class="card">
    <div class="panel-heading"><h2>WebSocket 进度示例</h2><span>task.progress</span></div>
    <div class="progress-track"><div class="progress-fill" :style="{ width: progress + '%' }"></div></div>
    <div class="progress-row">
      <span>进度 {{ progress }}% · {{ labels[status] }}</span>
      <div class="task-buttons">
        <button class="secondary" :disabled="!ready || busy || status === 'running'" @click="start">启动模拟任务</button>
        <button class="secondary" :disabled="!ready || busy || status !== 'running'" @click="cancel">取消任务</button>
      </div>
    </div>
    <p v-if="taskId" class="small wrap-text">Task ID: {{ taskId }}</p>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>
