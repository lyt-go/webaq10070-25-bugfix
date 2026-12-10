<template>
  <details class="cross-module-panel review-queue-panel" open data-testid="sign-review-queue-panel">
    <summary>签名复核受理队列（同路径多版本归属核查）</summary>
    <div v-if="!queue.length" class="queue-empty">暂无进行中的签名复核案件。</div>
    <ul v-else class="queue-list" data-testid="sign-review-queue">
      <li v-for="item in queue" :key="item.case.id" class="queue-item" :data-testid="`queue-case-${item.case.id}`">
        <div class="queue-main">
          <div class="queue-title">
            <strong>{{ item.case.id }}</strong>
            <span class="badge" :class="statusClass(item.case.status)">{{ item.case.status }}</span>
            <span class="queue-sign">{{ item.sign?.['稿件标识'] ?? `SIGN #${item.case.signId}` }}</span>
            <span class="queue-target">→ 产物 {{ item.artifact?.['稿件标识'] ?? `#${item.case.artifactId}` }} · {{ item.case.path }} @ {{ item.case.version || '未标注' }}</span>
          </div>
          <p class="queue-last">{{ lastEvent(item.case.id) }}</p>
        </div>
        <div class="queue-actions">
          <button type="button" class="btn" :data-testid="`queue-open-sign-${item.case.signId}`" @click="emit('open-sign', item.case.signId)">
            签名详情 / 补录证据
          </button>
          <button
            v-if="item.case.status !== '已办结'"
            type="button"
            class="btn primary"
            :data-testid="`queue-continue-${item.case.id}`"
            @click="emit('open-guard', item.case.id)"
          >继续提交（核对实际目标）</button>
        </div>
      </li>
    </ul>
    <p class="queue-note">
      规则：无编译版本标签的历史签名在补证前只能查阅原历史记录，不能直接放行同路径新版；
      归属无法确定的案件不阻断本批其他已证实版本；后续补证判断不会改写另一版已完成的结论。
    </p>
  </details>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { getReviewQueue } from '@/api/sign-association-service'
import type { SignReviewCase } from '@/data/sign-review-store'

const emit = defineEmits<{
  'open-sign': [signId: number]
  'open-guard': [caseId: string]
  changed: []
}>()

const tick = ref(0)
const queue = computed(() => {
  void tick.value
  return getReviewQueue()
})

function refresh() {
  tick.value += 1
  emit('changed')
}

// 父组件在动作后可通过 ref 调用 refresh；同时监听 window 自定义事件兜底。
defineExpose({ refresh })

function statusClass(status: string): string {
  if (status === '待重新受理') return 'badge-red'
  if (status === '已办结') return 'badge-green'
  return 'badge-blue'
}

function lastEvent(caseId: string): string {
  const c = queue.value.find((item) => item.case.id === caseId)?.case as SignReviewCase | undefined
  const last = c?.events[c.events.length - 1]
  return last ? `${last.at} ${last.message}` : ''
}
</script>

<style scoped>
.review-queue-panel { margin-bottom: 12px; }
.queue-list { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.queue-item { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; border: 1px solid var(--border, #cfdbd5); border-radius: 10px; padding: 10px 12px; background: #fff; }
.queue-main { min-width: 0; flex: 1; }
.queue-title { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; }
.queue-sign { font-weight: 700; }
.queue-target { color: var(--muted, #50665e); font-size: 12.5px; word-break: break-all; }
.queue-last { margin: 6px 0 0; font-size: 12.5px; color: #475569; line-height: 1.6; }
.queue-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.queue-note { margin: 10px 0 0; font-size: 12px; color: var(--muted, #50665e); line-height: 1.7; background: #f6f9f7; border-radius: 8px; padding: 8px 10px; }
.queue-empty { font-size: 13px; color: var(--muted, #50665e); padding: 6px 0; }
.badge { font-size: 11px; }
</style>
