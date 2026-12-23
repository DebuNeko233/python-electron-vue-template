<script setup lang="ts">
import { demo } from './messages'
import { computed, ref } from 'vue'
import { navigationItems, type PageId } from './navigation'
import type { BackendState, BackendStatus } from '../../../shared/bridge'
import AppSidebar from './AppSidebar.vue'
import './demo.css'
import DesktopDemo from './DesktopDemo.vue'
import EchoDemo from './EchoDemo.vue'
import EventLog from './EventLog.vue'
import TaskDemo from './TaskDemo.vue'
import { useBackendEvents } from '../composables/useBackendEvents'

defineProps<{ status: BackendStatus; state: BackendState }>()
const activePage = ref<PageId>('overview')
// 页面导航只切换内容显示，不销毁任务和表单组件，才能保留状态。
const currentPage = computed(
  () => navigationItems.find((item) => item.id === activePage.value) ?? navigationItems[0],
)

const shortcuts = [
  { page: 'http', channel: 'HTTP', title: 'api', description: 'apiHint' },
  { page: 'tasks', channel: 'WebSocket', title: 'live', description: 'liveHint' },
  { page: 'ipc', channel: 'Electron IPC', title: 'desktop', description: 'desktopHint' },
] as const

const { events } = useBackendEvents()
</script>

<template>
  <div class="layout">
    <AppSidebar :active-page="activePage" @navigate="activePage = $event" />
    <main class="content">
      <header class="topbar">
        <div>
          <p class="eyebrow">{{ demo('starter') }}</p>
          <h1>{{ demo(currentPage.id) }}</h1>
          <p class="subtitle">{{ demo(currentPage.description) }}</p>
        </div>
      </header>

      <slot />

      <div v-show="activePage === 'overview'" class="cards">
        <button v-for="item in shortcuts" :key="item.page" class="card metric" @click="activePage = item.page">
          <span class="metric-label">{{ item.channel }} <span aria-hidden="true">→</span></span>
          <strong>{{ demo(item.title) }}</strong>
          <span>{{ demo(item.description) }}</span>
        </button>
      </div>

      <div class="panels" :class="{ 'one-column': activePage === 'http' || activePage === 'ipc' }">
        <div v-show="activePage !== 'ipc'" class="panel-stack">
          <EchoDemo v-show="activePage === 'overview' || activePage === 'http'" :ready="status === 'ready'" />
          <TaskDemo
            v-show="activePage === 'overview' || activePage === 'tasks'"
            :ready="status === 'ready'"
          />
        </div>
        <div v-show="activePage !== 'http'" class="panel-stack">
          <DesktopDemo :state="state" v-show="activePage === 'overview' || activePage === 'ipc'" />
          <EventLog v-if="activePage === 'overview' || activePage === 'tasks'" :events="events" />
        </div>
      </div>

      <footer>{{ demo('footer') }}</footer>
    </main>
  </div>
</template>
