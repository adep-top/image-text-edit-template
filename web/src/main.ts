// 应用入口：Vue 3 + vue-router（上传 → 编辑 → 结果）。
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'

createApp(App).use(router).mount('#app')
