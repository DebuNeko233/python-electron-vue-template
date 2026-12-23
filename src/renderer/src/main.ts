import appConfig from '../../shared/app-config.json'
import { createApp } from 'vue'
import App from './App.vue'
import './styles/main.css'

document.title = appConfig.productName
createApp(App).mount('#app')
