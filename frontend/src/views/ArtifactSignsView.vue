<template>
  <section class="page artifact-signs-page" data-testid="artifact-signs-page">
    <header class="page-head">
      <div>
        <h2>产物签名结果</h2>
        <p class="page-desc">按「产物路径 + 编译版本」核对该版本确实有效的签名材料；同路径其他版本的材料不会混入本版核验入口。</p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/artifact" data-testid="artifact-signs-back-list">返回产物列表</RouterLink>
        <RouterLink class="btn ghost" to="/sign" data-testid="artifact-signs-to-sign">前往签名验证页面</RouterLink>
      </div>
    </header>

    <div class="assoc-page-card">
      <ArtifactSignPanel
        v-if="artifactId"
        :artifact-id="artifactId"
        @switch-artifact="onSwitch"
        @open-sign="openSign"
      />
      <div v-else class="empty-state">缺少产物编号，请从产物列表进入。</div>
    </div>

    <SignAttributionDialog :sign-id="signDialogId" @close="signDialogId = null" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ArtifactSignPanel from '@/components/ArtifactSignPanel.vue'
import SignAttributionDialog from '@/components/SignAttributionDialog.vue'

const route = useRoute()
const router = useRouter()
const signDialogId = ref<number | null>(null)

const artifactId = computed(() => {
  const raw = route.params.id
  const n = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isFinite(n) && n > 0 ? n : null
})

function onSwitch(id: number) {
  void router.push(`/artifact/${id}`)
}

function openSign(signId: number) {
  signDialogId.value = signId
}
</script>

<style scoped>
.assoc-page-card { background: transparent; }
.artifact-signs-page :deep(.artifact-sign-panel) { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 18px; }
</style>
