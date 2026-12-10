<template>
  <div v-for="c in cases" :key="c.id" class="case-line" :data-testid="`case-line-${c.id}`">
    <span class="badge" :class="caseBadgeClass(c.status)">{{ c.status }}</span>
    <span>复核案件 {{ c.id }} · 目标版本 {{ c.version || '未标注' }} · {{ c.operator }}</span>
    <button
      v-if="c.status !== '已办结'"
      type="button"
      class="link"
      :data-testid="`continue-review-${c.id}`"
      @click="emit('continue', c.id)"
    >继续提交（核对实际目标）</button>
    <span v-else class="case-done">已办结（结论仅作用于目标版本）</span>
  </div>
</template>

<script setup lang="ts">
import type { SignReviewCase } from '@/data/sign-review-store'

defineProps<{ cases: SignReviewCase[] }>()
const emit = defineEmits<{ continue: [caseId: string] }>()

function caseBadgeClass(status: string): string {
  if (status === '待重新受理') return 'badge-red'
  if (status === '已办结') return 'badge-green'
  return 'badge-blue'
}
</script>

<style scoped>
.case-line { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; padding-top: 8px; border-top: 1px dashed #e2e8f0; font-size: 12.5px; color: #475569; }
.case-done { color: #166534; }
.badge { font-size: 11px; }
</style>
