import { createRouter, createWebHistory } from 'vue-router'
import UploadPage from '../pages/UploadPage.vue'
import EditPage from '../pages/EditPage.vue'
import ResultPage from '../pages/ResultPage.vue'
import HistoryPage from '../pages/HistoryPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  /**
   * 评审 M1：路由切换回到页首（浏览器前进/后退恢复原位置）。
   * 没有它时，在编辑页滚动到底部提交后结果页首屏停在中段，步骤条与「返回编辑」被顶出视口。
   */
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition !== null && savedPosition !== undefined) return savedPosition
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'upload', component: UploadPage },
    { path: '/edit', name: 'edit', component: EditPage },
    { path: '/result', name: 'result', component: ResultPage },
    { path: '/history', name: 'history', component: HistoryPage },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})