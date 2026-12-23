<script setup lang="ts">
import appConfig from '../../../shared/app-config.json'
import type { BackendState, BackendStatus } from '../../../shared/bridge'

defineProps<{ status: BackendStatus; state: BackendState }>()
</script>

<template>
  <main class="content">
    <header class="topbar">
      <h1>{{ appConfig.productName }}</h1>
    </header>
    <!-- 保留连接状态、重试和设置入口。业务内容放在下方。 -->
    <slot />
  </main>
</template>
