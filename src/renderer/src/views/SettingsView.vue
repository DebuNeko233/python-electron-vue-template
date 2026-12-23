<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import appConfig from '../../../shared/app-config.json'
import type { BackendState, LogTarget } from '../../../shared/bridge'
import RuntimeBar from '../components/RuntimeBar.vue'
import { language, persistent, setLanguage, setTheme, t, theme } from '../composables/usePreferences'
import { allowsDesktop, openLogDirectory } from '../services/desktop'

defineProps<{ state: BackendState; diagnostic: string }>()
const themes = ['system', 'light', 'dark'] as const
const error = ref<'logError' | 'closeError'>()
watchEffect(() => { document.title = t('settings') + ' · ' + appConfig.productName })

async function openLogs(target: LogTarget) {
  error.value = undefined
  try { await openLogDirectory(target) }
  catch { error.value = 'logError' }
}

async function close() {
  try { await window.desktop.system.closeWindow() }
  catch { error.value = 'closeError' }
}
</script>

<template>
  <main class="settings">
    <header class="topbar">
      <h1>{{ t('settings') }}</h1>
      <button class="secondary" @click="close">{{ t('close') }}</button>
    </header>
    <section class="card">
      <div class="row">
        <h2>{{ t('appearance') }}</h2>
        <div role="group" :aria-label="t('appearance')">
          <button v-for="option in themes" :key="option" :aria-pressed="theme === option" @click="setTheme(option)">
            {{ t(option) }}
          </button>
        </div>
      </div>
      <div class="row">
        <h2>{{ t('language') }}</h2>
        <div role="group" :aria-label="t('language')">
          <button :aria-pressed="language === 'zh-CN'" lang="zh-CN" @click="setLanguage('zh-CN')">简体中文</button>
          <button :aria-pressed="language === 'en'" lang="en" @click="setLanguage('en')">English</button>
        </div>
      </div>
      <p v-if="!persistent" role="alert" class="error">{{ t('temporary') }}</p>
      <div class="row details">
        <h2>{{ t('connection') }}</h2>
        <RuntimeBar :state="state" settings />
        <p v-if="diagnostic" class="diagnostic">{{ t('diagnostics') }} · {{ diagnostic }}</p>
      </div>
      <div v-if="allowsDesktop(state, 'desktop.logs')" class="row">
        <h2>{{ t('logs') }}</h2>
        <div class="actions">
          <button class="text-button" @click="openLogs('electron')">{{ t('electronLogs') }}</button>
          <button class="text-button" @click="openLogs('python')">{{ t('pythonLogs') }}</button>
        </div>
      </div>
      <p v-if="error" role="alert" class="error">{{ t(error) }}</p>
    </section>
  </main>
</template>

<style scoped>
.settings { margin:auto; max-width:740px; padding:24px; font-size:13px; }
.settings h1 { font-size:24px; }
.settings .card { padding:0 20px; }
.row { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:18px 0; }
.row + .row { border-top:1px solid var(--line); }
.details { display:grid; }
.details .runtime-bar, .diagnostic { margin:0; }
.diagnostic { overflow-wrap:anywhere; color:var(--muted); }
.actions { display:flex; flex-wrap:wrap; gap:12px; }
[role=group] { display:flex; padding:3px; gap:3px; border-radius:10px; background:var(--inset); }
[aria-pressed] { padding:8px 12px; border-radius:8px; }
[aria-pressed=false] { background:transparent; color:var(--muted); }
[aria-pressed=false]:hover { color:var(--text); background:var(--panel); }
</style>
