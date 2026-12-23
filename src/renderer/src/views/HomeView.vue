<script setup lang="ts">
import appConfig from '../../../shared/app-config.json'
import type { BackendStatus } from '../../../shared/bridge'

defineProps<{ status: BackendStatus }>()
</script>

<template>
  <main class="content">
    <header class="topbar">
      <h1>{{ appConfig.productName }}</h1>
      <div role="status" class="status" :class="status">
        <span class="indicator"></span> Python {{ status }}
      </div>
    </header>
    <!-- 保留连接异常和重试入口。业务内容放在下方。 -->
    <slot />
  </main>
</template>

<style scoped>
h1 { overflow-wrap: anywhere; }
</style>
