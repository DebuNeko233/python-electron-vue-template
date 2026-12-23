<script setup lang="ts">
import { ref } from 'vue'
import type { BackendState } from '../../../shared/bridge'
import { t } from '../composables/usePreferences'

defineProps<{ state: BackendState; settings?: boolean }>()
const error = ref<'signOutFailed' | 'openSettingsFailed'>()
const working = ref(false)

async function action(type: 'logout' | 'settings') {
  if (working.value) return
  error.value = undefined
  working.value = true
  try {
    if (type === 'logout') await window.desktop.backend.request('POST', '/api/accounts/logout', {})
    else await window.desktop.system.openWindow('settings')
  } catch {
    error.value = type === 'logout' ? 'signOutFailed' : 'openSettingsFailed'
  } finally {
    working.value = false
  }
}
</script>

<template>
  <section class="runtime-bar" :aria-label="t('connection')">
    <div class="channels" role="status">
      <span :class="state.process">Python <b>{{ t(state.process) }}</b></span>
      <span :class="state.http">HTTP <b>{{ t(state.http) }}</b></span>
      <span :class="state.websocket">WebSocket <b>{{ t(state.websocket) }}</b></span>
    </div>
    <div v-if="!settings" class="tools">
      <template v-if="state.account">
        <span class="account" :title="state.account">{{ state.account }}</span>
        <button class="text-button" :disabled="working" @click="action('logout')">{{ t('signOut') }}</button>
      </template>
      <button class="secondary" :disabled="working" @click="action('settings')">{{ t('settings') }}</button>
    </div>
    <p v-if="error" role="alert" class="error">{{ t(error) }}</p>
  </section>
</template>

<style scoped>
.runtime-bar, .channels, .tools { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
.runtime-bar { justify-content:space-between; margin-bottom:20px; }
.channels { gap:12px 24px; color:var(--muted); font-size:12px; }
.channels span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.channels span::before { content:''; width:7px; height:7px; border-radius:50%; background:var(--warning); }
.channels .connected::before, .channels .ready::before, .channels .running::before { background:var(--success); }
.channels .external::before { background:var(--accent); }
.channels .failed::before, .channels .offline::before, .channels .stopped::before { background:var(--danger); }
.channels b { color:var(--text); font-weight:600; }
.tools { font-size:13px; }
.account { max-width:14ch; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
</style>
