<script setup lang="ts">
import { demo } from './messages'
import type { BackendEvent } from '../../../shared/bridge'

defineProps<{ events: BackendEvent[] }>()
</script>

<template>
  <section class="card">
    <div class="panel-heading"><h2>{{ demo('eventLog') }}</h2><span>{{ demo('recent') }}</span></div>
    <div class="event-log">
      <p v-if="!events.length" class="muted">{{ demo('waiting') }}</p>
      <p v-for="message in events" :key="message.sequence">
        {{ message.event }} · {{ JSON.stringify(message.data) }}
      </p>
    </div>
  </section>
</template>
