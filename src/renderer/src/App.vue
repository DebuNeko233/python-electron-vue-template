<script setup lang="ts">
import appConfig from '../../shared/app-config.json'
import AccountLogin from './components/AccountLogin.vue'
import BackendNotice from './components/BackendNotice.vue'
import RuntimeBar from './components/RuntimeBar.vue'
import { useBackendConnection } from './composables/useBackendConnection'
import { t } from './composables/usePreferences'
import SettingsView from './views/SettingsView.vue'
import Workspace from './demo/Workspace.vue'

const settings = location.hash === '#settings'
const { state, verified, diagnostic, retrying, retry, unavailable } = useBackendConnection()
</script>

<template>
  <main v-if="!state" class="content" role="status">
    {{ unavailable ? t('noDiagnostics') : t('checking') }}
  </main>
  <SettingsView v-else-if="settings" :state="state" :diagnostic="diagnostic" />
  <main v-else-if="!verified || (state.accounts && !state.account)" class="content">
    <h1>{{ appConfig.productName }}</h1>
    <RuntimeBar :state="state" />
    <BackendNotice :state="state" :diagnostic="diagnostic" :retrying="retrying" @retry="retry" />
    <AccountLogin v-if="state.accounts" :ready="state.http === 'ready'" />
  </main>
  <Workspace v-else :key="state.account ?? ''" :status="state.status" :state="state">
    <RuntimeBar :state="state" />
    <BackendNotice :state="state" :diagnostic="diagnostic" :retrying="retrying" @retry="retry" />
  </Workspace>
</template>
