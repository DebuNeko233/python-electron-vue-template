<script setup lang="ts">
import BackendNotice from './components/BackendNotice.vue'
import { useBackendConnection } from './composables/useBackendConnection'
import Workspace from './demo/Workspace.vue'

const { status, diagnostic, retrying, retry } = useBackendConnection()
</script>

<template>
  <Workspace :status="status">
    <BackendNotice :status="status" :diagnostic="diagnostic" :retrying="retrying" @retry="retry" />
  </Workspace>
</template>
