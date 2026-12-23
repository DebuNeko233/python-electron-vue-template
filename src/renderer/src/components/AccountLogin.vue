<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../composables/usePreferences'

const props = defineProps<{ ready: boolean }>()
const username = ref('')
const password = ref('')
const busy = ref(false)
const error = ref<'loginError' | 'loginWait'>()

async function login() {
  if (busy.value || !props.ready || !username.value.trim() || !password.value) return
  busy.value = true
  error.value = undefined
  try {
    // 主进程维护会话。页面不保存令牌、密码或失败响应内容。
    await window.desktop.backend.request('POST', '/api/accounts/login', {
      username: username.value.trim(), password: password.value,
    })
  } catch (caught) {
    error.value = /\b429\b/.test(String(caught)) ? 'loginWait' : 'loginError'
  } finally {
    password.value = ''
    busy.value = false
  }
}
</script>

<template>
  <form class="card login" @submit.prevent="login">
    <h2>{{ t('signIn') }}</h2>
    <label>{{ t('username') }}
      <input v-model="username" autocomplete="username" :disabled="busy" required />
    </label>
    <label>{{ t('password') }}
      <input v-model="password" type="password" autocomplete="current-password" :disabled="busy" required />
    </label>
    <p v-if="error" class="error" role="alert">{{ t(error) }}</p>
    <button :disabled="busy || !ready || !username.trim() || !password">{{ t('signIn') }}</button>
  </form>
</template>

<style scoped>
.login { display:grid; gap:18px; max-width:380px; margin:8vh auto 0; padding:32px; }
.login label { display:grid; gap:8px; font-size:14px; }
</style>
