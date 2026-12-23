<script setup lang="ts">
import { demo } from './messages'
import { ref } from 'vue'
import { t } from '../composables/usePreferences'
import { allowsDesktop, openLogDirectory, selectFile } from '../services/desktop'
import type { BackendState, LogTarget } from '../../../shared/bridge'
import { createLogger } from '../services/logger'

defineProps<{ state: BackendState }>()
const selectedFile = ref<string | null>()
const error = ref<'file' | 'logs'>()
const log = createLogger('DesktopDemo')

async function chooseFile(): Promise<void> {
  error.value = undefined
  try {
    const chosen = await selectFile()
    selectedFile.value = chosen
    // 只记录操作结果，不写用户所选文件的完整路径。
    log.info(chosen === null ? 'File selection cancelled' : 'File selected')
  } catch {
    error.value = 'file'
    log.warn('File picker failed')
  }
}

async function openLogs(target: LogTarget): Promise<void> {
  error.value = undefined
  try {
    await openLogDirectory(target)
  } catch {
    error.value = 'logs'
    log.warn('Unable to open log directory')
  }
}
</script>

<template>
  <section id="ipc" class="card">
    <div class="panel-heading"><h2>{{ demo('ipcTitle') }}</h2><span>preload bridge</span></div>
    <p class="description">{{ demo('ipcDetails') }}</p>
    <button class="secondary" :disabled="!allowsDesktop(state, 'desktop.files')" @click="chooseFile">{{ demo('choose') }}</button>
    <p class="small wrap-text">{{ selectedFile ?? demo(selectedFile === null ? 'fileCancelled' : 'fileIdle') }}</p>
    <div class="task-buttons">
      <button class="text-button" :disabled="!allowsDesktop(state, 'desktop.logs')" @click="openLogs('electron')">{{ t('electronLogs') }}</button>
      <button class="text-button" :disabled="!allowsDesktop(state, 'desktop.logs')" @click="openLogs('python')">{{ t('pythonLogs') }}</button>
    </div>
    <p v-if="state.http === 'ready' && (!allowsDesktop(state, 'desktop.logs') || !allowsDesktop(state, 'desktop.files'))" class="small">
      {{ demo('limitedAccess') }}
    </p>
    <p v-if="error" class="error">{{ error === 'file' ? demo('fileError') : t('logError') }}</p>
  </section>
</template>
