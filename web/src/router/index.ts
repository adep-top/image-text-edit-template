import { createRouter, createWebHistory } from 'vue-router'
import UploadPage from '../pages/UploadPage.vue'
import EditPage from '../pages/EditPage.vue'
import ResultPage from '../pages/ResultPage.vue'
import HistoryPage from '../pages/HistoryPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'upload', component: UploadPage },
    { path: '/edit', name: 'edit', component: EditPage },
    { path: '/result', name: 'result', component: ResultPage },
    { path: '/history', name: 'history', component: HistoryPage },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})