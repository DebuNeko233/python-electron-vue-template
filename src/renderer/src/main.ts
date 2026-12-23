import { createApp } from 'vue'
import { name } from '../../../package.json'
import appConfig from '../../shared/app-config.json'
import App from './App.vue'
import { installPreferences } from './composables/usePreferences'
import './styles/main.css'

const dispose = installPreferences(name)
if (import.meta.hot) import.meta.hot.dispose(dispose)
document.title = appConfig.productName
createApp(App).mount('#app')
