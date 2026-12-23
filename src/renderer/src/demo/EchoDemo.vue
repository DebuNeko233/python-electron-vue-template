<script setup lang="ts">
import { demo } from './messages'
import { ref } from 'vue'
import { echoMessage } from './backend-api'
import { createLogger } from '../services/logger'

const props = defineProps<{ ready: boolean }>()

const input = ref('Hello from Vue!')
const result = ref('')
const error = ref(false)
const sending = ref(false)
const log = createLogger('EchoDemo')

async function send(): Promise<void> {
  if (!props.ready || sending.value || !input.value.trim()) return
  sending.value = true
  error.value = false
  try {
    const response = await echoMessage(input.value)
    result.value = response.message + ' · ' + response.from
    log.info('HTTP echo succeeded')
  } catch {
    error.value = true
    log.error('HTTP echo failed')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <section id="http" class="card">
    <div class="panel-heading"><h2>{{ demo('httpTitle') }}</h2><span>POST /api/echo</span></div>
    <label for="echo-input">{{ demo('httpLabel') }}</label>
    <div class="input-row">
      <input id="echo-input" v-model="input" maxlength="500" @keyup.enter="send" />
      <button :disabled="!ready || sending || !input.trim()" @click="send">{{ demo('send') }}</button>
    </div>
    <div class="result">{{ result || demo('emptyReply') }}</div>
    <p v-if="error" class="error">{{ demo('sendError') }}</p>
  </section>
</template>
