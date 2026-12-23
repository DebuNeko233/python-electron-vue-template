<script setup lang="ts">
import { demo } from './messages'
import { ref, watch } from 'vue'
import { useBackendEvent } from '../composables/useBackendEvents'
import { cancelDemoTask, getDemoTask, startDemoTask, type DemoTaskStatus } from './backend-api'

const props = defineProps<{ ready: boolean }>()

const taskId = ref('')
const progress = ref(0)
const status = ref<DemoTaskStatus | 'idle' | 'missing'>('idle')
const error = ref(false)
const busy = ref(false)
let revision = 0

async function refresh(): Promise<void> {
  if (!taskId.value || !props.ready) return
  const current = ++revision
  try {
    const job = await getDemoTask(taskId.value)
    // 等 HTTP 返回时用户可能已开启另一个任务，旧请求不能覆盖新任务状态。
    if (current !== revision) return
    error.value = false
    status.value = job.status
    progress.value = job.progress
  } catch (caught) {
    if (current !== revision) return
    if (String(caught).includes('TASK_NOT_FOUND')) status.value = 'missing'
    else error.value = true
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
  error.value = false
  try {
    const result = await startDemoTask()
    revision++
    taskId.value = result.task_id
    status.value = 'running'
    progress.value = 0
    await refresh()
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}

async function cancel(): Promise<void> {
  if (!taskId.value || status.value !== 'running' || busy.value) return
  busy.value = true
  error.value = false
  try {
    const job = await cancelDemoTask(taskId.value)
    revision++
    error.value = false
    status.value = job.status
    progress.value = job.progress
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section id="tasks" class="card">
    <div class="panel-heading"><h2>{{ demo('progressTitle') }}</h2><span>task.progress</span></div>
    <div class="progress-track"><div class="progress-fill" :style="{ width: progress + '%' }"></div></div>
    <div class="progress-row">
      <span>{{ demo('progress') }} {{ progress }}% · {{ demo(status) }}</span>
      <div class="task-buttons">
        <button class="secondary" :disabled="!ready || busy || status === 'running'" @click="start">{{ demo('start') }}</button>
        <button class="secondary" :disabled="!ready || busy || status !== 'running'" @click="cancel">{{ demo('cancel') }}</button>
      </div>
    </div>
    <p v-if="taskId" class="small wrap-text">Task ID: {{ taskId }}</p>
    <p v-if="error" class="error">{{ demo('taskError') }}</p>
  </section>
</template>
