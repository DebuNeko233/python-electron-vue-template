<script setup lang="ts">
import type { BackendState } from '../../../shared/bridge'
import { t } from '../composables/usePreferences'

defineProps<{
  state: BackendState
  diagnostic: string
  retrying: boolean
}>()

defineEmits<{ retry: [] }>()
</script>

<template>
  <section v-if="state.status === 'offline' || state.status === 'failed'" class="connection-notice" role="alert">
    <div>
      <strong>Python {{ t(state.status) }}</strong>
      <p>{{ diagnostic || t('offlineHint') }}</p>
    </div>
    <button class="secondary" :disabled="retrying" @click="$emit('retry')">
      {{ retrying ? t('connecting') : t('retry') }}
    </button>
  </section>
  <section v-else-if="state.http === 'ready' && (!state.accounts || state.account)
    && (state.websocket === 'reconnecting' || state.websocket === 'offline')"
    class="connection-notice" role="status">
    {{ t('streamInterrupted') }}
  </section>
</template>
