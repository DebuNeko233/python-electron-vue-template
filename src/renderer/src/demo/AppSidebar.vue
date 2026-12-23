<script setup lang="ts">
import { demo } from './messages'
import appConfig from '../../../shared/app-config.json'
import { navigationItems, type PageId } from './navigation'

defineProps<{ activePage: PageId }>()
const emit = defineEmits<{ navigate: [page: PageId] }>()
</script>

<template>
  <aside class="sidebar">
    <div class="brand">
      <span class="logo">{{ Array.from(appConfig.productName)[0] }}</span>
      <span class="product" :title="appConfig.productName">{{ appConfig.productName }}</span>
    </div>
    <nav :aria-label="demo('pages')">
      <button
        v-for="item in navigationItems"
        :key="item.id"
        type="button"
        class="nav-item"
        :class="{ selected: activePage === item.id }"
        :aria-current="activePage === item.id ? 'page' : undefined"
        @click="emit('navigate', item.id)"
      >
        <span class="nav-symbol" aria-hidden="true">{{ item.icon }}</span>
        {{ demo(item.id) }}
      </button>
    </nav>
    <div class="sidebar-note">Python + Electron + Vue<br />{{ demo('starter') }}</div>
  </aside>
</template>
