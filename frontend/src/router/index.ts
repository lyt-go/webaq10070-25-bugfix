import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import ArtifactSignsView from '@/views/ArtifactSignsView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 产物版本 → 该版本的签名结果详情页（必须放在单段的 /:moduleKey 之前）。
    { path: '/artifact/:id', name: 'artifact-signs', component: ArtifactSignsView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
