<template>
  <div v-if="caseId && caseData" class="modal-backdrop" data-testid="target-confirm-dialog" @click.self="emit('close')">
    <div class="modal target-modal" role="dialog" aria-modal="true" aria-label="核对操作的实际目标">
      <h3>核对这笔操作的实际目标</h3>
      <p class="guard-lead">
        继续提交前，请先从签名验证页面返回<strong>产物列表</strong>，按「产物路径 + 编译版本」核对本次操作的实际目标。
        补证前，缺少版本标签的历史签名只能查阅原历史记录，不能用它直接放行新版。
      </p>

      <div class="target-box" data-testid="target-box">
        <dl>
          <div><dt>复核案件</dt><dd data-testid="target-case-id">{{ caseData.case.id }}（{{ caseData.case.status }}）</dd></div>
          <div><dt>实际产物路径</dt><dd class="mono" data-testid="target-path">{{ caseData.artifact?.['产物路径'] ?? caseData.case.path }}</dd></div>
          <div><dt>实际编译版本</dt><dd data-testid="target-version">{{ (caseData.artifact?.['编译版本'] ?? caseData.case.version) || '未标注' }}</dd></div>
          <div><dt>产物标识</dt><dd>{{ caseData.artifact?.['稿件标识'] ?? '—' }}</dd></div>
          <div><dt>签名记录</dt><dd>{{ caseData.sign?.['稿件标识'] ?? `SIGN #${caseData.case.signId}` }}（{{ caseData.sign?.['签名算法'] ?? '—' }} / {{ caseData.sign?.['验证结果'] ?? '—' }}）</dd></div>
          <div><dt>签名对象</dt><dd class="mono">{{ caseData.sign?.['签名对象'] ?? caseData.case.path }}</dd></div>
          <div v-if="caseData.case.evidenceResolved"><dt>补证归属</dt><dd class="ok-text">证据已确定归属到该版本</dd></div>
          <div v-else><dt>补证状态</dt><dd class="warn-text">尚未补录可确定版本的证据，归属仍以本次人工核对目标为准</dd></div>
        </dl>
      </div>

      <label class="action-pick">
        <span>本次对签名记录执行的动作</span>
        <select v-model="action" data-testid="target-action-select">
          <option v-for="a in actions" :key="a" :value="a">{{ a }}</option>
        </select>
      </label>

      <label class="confirm-check">
        <input type="checkbox" v-model="acknowledged" data-testid="target-confirm-check" />
        <span>我已返回产物列表核对：这笔操作的实际目标就是上面的路径与编译版本，不会把旧签名用于另一版本。</span>
      </label>

      <p v-if="message" class="guard-message" :class="ok ? 'ok-text' : 'error-text'" data-testid="target-submit-message">{{ message }}</p>

      <div class="page-actions dialog-actions">
        <button type="button" class="btn ghost" data-testid="target-back-to-artifacts" @click="backToArtifacts">
          返回产物列表核对
        </button>
        <button type="button" class="btn" @click="emit('close')">取消</button>
        <button
          type="button"
          class="btn primary"
          data-testid="target-confirm-submit"
          :disabled="!acknowledged || submitting || done"
          @click="confirmSubmit"
        >
          {{ done ? '已提交' : submitting ? '提交中…' : '确认实际目标并继续提交' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { listRows } from '@/data/local-store'
import { moduleMeta } from '@/api/local-service'
import { submitReviewAction } from '@/api/sign-association-service'
import { listReviewCases, type SignReviewCase } from '@/data/sign-review-store'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ caseId: string | null }>()
const emit = defineEmits<{ close: []; changed: [] }>()

const router = useRouter()
const actions = moduleMeta('sign').actions
const acknowledged = ref(false)
const submitting = ref(false)
const done = ref(false)
const message = ref('')
const ok = ref(false)
const tick = ref(0)

watch(
  () => props.caseId,
  () => {
    acknowledged.value = false
    done.value = false
    message.value = ''
    tick.value += 1
  },
)

const caseData = computed<{ case: SignReviewCase; sign?: EntryRow; artifact?: EntryRow } | null>(() => {
  void tick.value
  if (!props.caseId) return null
  const c = listReviewCases().find((item) => item.id === props.caseId)
  if (!c) return null
  return {
    case: c,
    sign: listRows('sign').find((r) => Number(r.id) === c.signId),
    artifact: listRows('artifact').find((r) => Number(r.id) === c.artifactId),
  }
})

const action = ref('验证签名')

function backToArtifacts() {
  emit('close')
  void router.push('/artifact')
}

function confirmSubmit() {
  if (!props.caseId || !acknowledged.value) return
  submitting.value = true
  message.value = ''
  try {
    const result = submitReviewAction(props.caseId, action.value, true)
    ok.value = result.ok
    message.value = result.message
    if (result.ok) {
      done.value = true
      emit('changed')
      tick.value += 1
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.modal-backdrop { z-index: 60; }
.target-modal { width: min(680px, 100%); }
.guard-lead { font-size: 13px; line-height: 1.7; color: #50665e; margin: 8px 0 14px; }
.target-box { border: 1px solid var(--border, #cfdbd5); border-radius: 10px; background: #f6f9f7; padding: 12px 14px; margin-bottom: 14px; }
.target-box dl { display: grid; grid-template-columns: 130px 1fr; gap: 8px 12px; margin: 0; }
.target-box dt { font-size: 12px; color: var(--muted, #50665e); }
.target-box dd { margin: 0; font-size: 13px; font-weight: 600; word-break: break-all; }
.mono { font-family: 'IBM Plex Mono', monospace; }
.action-pick { display: flex; align-items: center; gap: 10px; font-size: 13px; margin-bottom: 12px; }
.action-pick select { padding: 6px 10px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; }
.confirm-check { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.6; background: #fff8ec; border: 1px solid #e7c98a; border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; cursor: pointer; }
.confirm-check input { margin-top: 3px; }
.guard-message { font-size: 13px; margin: 0 0 10px; }
.ok-text { color: #166534; }
.warn-text { color: #92400e; }
.error-text { color: #b42318; }
.dialog-actions { justify-content: flex-end; flex-wrap: wrap; }
</style>
