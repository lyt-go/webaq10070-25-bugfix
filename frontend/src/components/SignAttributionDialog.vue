<template>
  <div v-if="signId != null && view" class="modal-backdrop" data-testid="sign-attribution-dialog" @click.self="emit('close')">
    <div class="modal dialog-wide" role="dialog" aria-modal="true" aria-label="签名详情与版本归属">
      <header class="dlg-head">
        <div>
          <h3>签名详情与版本归属</h3>
          <p class="dlg-sub">{{ view.sign['稿件标识'] ?? `SIGN #${signId}` }} · {{ view.sign['签名算法'] }} · 验证结果 {{ view.sign['验证结果'] }}</p>
        </div>
        <button type="button" class="btn ghost" data-testid="sign-dialog-close" @click="emit('close')">关闭</button>
      </header>

      <div class="attr-card" :class="attribCardClass" data-testid="sign-attribution-card">
        <div class="attr-row">
          <span class="attr-label">签名对象</span>
          <span class="mono">{{ view.attribution.path || '—' }}</span>
        </div>
        <div class="attr-row">
          <span class="attr-label">编译版本标签</span>
          <span>
            <span v-if="view.attribution.tagVersion" class="badge badge-green" data-testid="sign-tag-version">{{ view.attribution.tagVersion }}</span>
            <span v-else class="badge badge-yellow" data-testid="sign-no-version-tag">无编译版本标签（历史记录）</span>
          </span>
        </div>
        <div class="attr-row">
          <span class="attr-label">归属判定</span>
          <span class="badge" :class="attributionBadgeClass">{{ kindLabel(view.attribution.kind) }}</span>
        </div>
        <p class="attr-basis" data-testid="sign-attribution-basis">{{ view.attribution.basis }}</p>
        <p class="attr-hint">{{ view.attribution.hint }}</p>
        <p v-if="view.sign['补录证据']" class="attr-evidence" data-testid="sign-evidence-text">
          <strong>补录证据：</strong>{{ view.sign['补录证据'] }}
          <span v-if="view.sign['证据来源']">（来源：{{ view.sign['证据来源'] }}）</span>
        </p>
      </div>

      <section class="dlg-section">
        <h4>同路径产物版本（归属按版本独立计算）</h4>
        <ul class="artifact-ref-list" data-testid="sign-sibling-artifacts">
          <li v-for="a in view.siblingArtifacts" :key="a.id">
            <span class="mono">{{ a['产物路径'] }}</span>
            <span class="badge badge-blue">{{ a['编译版本'] || '未标注' }}</span>
            <span class="badge badge-gray">{{ a.status }}</span>
            <button type="button" class="link" :data-testid="`goto-artifact-${a.id}`" @click="openArtifact(a.id)">查看该产物版本的签名结果</button>
          </li>
          <li v-if="!view.siblingArtifacts.length" class="muted">产物列表中没有同路径记录。</li>
        </ul>
      </section>

      <section class="dlg-section">
        <div class="section-head">
          <h4>复核案件与处置</h4>
          <button type="button" class="btn primary" :data-testid="`open-evidence-${signId}`" @click="evidenceOpen = true">补录证据</button>
        </div>
        <p v-if="!view.cases.length" class="muted">
          暂无针对该签名的复核案件。可从某一产物版本的「签名结果」中以该记录发起查证。
        </p>
        <article v-for="c in view.cases" :key="c.id" class="review-card" :data-testid="`review-card-${c.id}`">
          <div class="review-head">
            <strong data-testid="review-case-id">{{ c.id }}</strong>
            <span class="badge" :class="caseBadgeClass(c.status)">{{ c.status }}</span>
            <span class="muted">目标：{{ c.path }} @ {{ c.version || '未标注' }}（产物 #{{ c.artifactId }}）· {{ c.operator }}</span>
          </div>
          <ul class="event-list">
            <li v-for="(ev, i) in c.events.slice(-3)" :key="i" class="event-item">
              <span class="event-at">{{ ev.at }}</span>
              <span>{{ ev.message }}</span>
            </li>
          </ul>
          <div class="review-actions">
            <button
              v-if="c.status !== '已办结'"
              type="button"
              class="btn primary"
              :data-testid="`sign-dialog-continue-${c.id}`"
              @click="guardCaseId = c.id"
            >核对实际目标并继续提交</button>
            <template v-if="c.status === '待重新受理'">
              <button type="button" class="btn" :data-testid="`investigate-button-${c.id}`" @click="toggleInvestigate(c.id)">
                查清这次实际采用的签名
              </button>
              <button type="button" class="btn" :data-testid="`reaccept-button-${c.id}`" @click="reaccept(c.id)">
                重新受理复核
              </button>
            </template>
            <span v-if="c.status === '已办结'" class="muted">案件已办结（{{ c.resolution || '已完成' }}），其结论不影响其他版本。</span>
          </div>

          <div v-if="investigatingCaseId === c.id" class="investigate-box" data-testid="investigate-box">
            <p class="muted">同路径签名候选（按归属依据列出），选定本次实际采用的记录后，原案件归档并把复核转入该签名：</p>
            <div v-for="cand in candidates" :key="cand.sign.id" class="candidate-row" :data-testid="`candidate-${cand.sign.id}`">
              <div>
                <strong>{{ cand.sign['稿件标识'] || `SIGN #${cand.sign.id}` }}</strong>
                <span class="badge" :class="resultBadgeClass(String(cand.sign['验证结果'] ?? ''))">{{ cand.sign['验证结果'] || '未知' }}</span>
                <span class="badge" :class="cand.attribution.attributed ? 'badge-green' : 'badge-yellow'">{{ kindLabel(cand.attribution.kind) }}</span>
                <span class="muted">{{ cand.sign['编译版本'] ? `标签 ${cand.sign['编译版本']}` : '无版本标签' }} · {{ cand.sign['登记日期'] }}</span>
              </div>
              <button
                type="button"
                class="btn"
                :data-testid="`investigate-pick-${c.id}-${cand.sign.id}`"
                @click="pickActualSign(c.id, Number(cand.sign.id))"
              >选定为实际采用签名</button>
            </div>
          </div>
        </article>
      </section>

      <p v-if="actionMessage" class="dlg-message" :class="messageOk ? 'ok-text' : 'error-text'" data-testid="sign-dialog-message">{{ actionMessage }}</p>

      <div class="page-actions dlg-footer">
        <button type="button" class="btn ghost" data-testid="sign-dialog-back-artifacts" @click="backToArtifacts">返回产物列表核对</button>
        <button type="button" class="btn" @click="emit('close')">完成</button>
      </div>
    </div>

    <EvidenceDialog :sign-id="signId" :open="evidenceOpen" @close="evidenceOpen = false" @changed="refresh" />
    <TargetConfirmDialog :case-id="guardCaseId" @close="guardCaseId = null" @changed="refresh" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  getSignAttributionView,
  investigateActualSign,
  listPathSignCandidates,
  reacceptReview,
} from '@/api/sign-association-service'
import type { AttributionKind } from '@/domain/sign-link'
import EvidenceDialog from './EvidenceDialog.vue'
import TargetConfirmDialog from './TargetConfirmDialog.vue'

const props = defineProps<{ signId: number | null }>()
const emit = defineEmits<{ close: []; changed: []; 'open-artifact': [id: number] }>()

const router = useRouter()
const tick = ref(0)
const evidenceOpen = ref(false)
const guardCaseId = ref<string | null>(null)
const investigatingCaseId = ref<string | null>(null)
const actionMessage = ref('')
const messageOk = ref(false)

const view = computed(() => {
  void tick.value
  if (props.signId == null) return null
  return getSignAttributionView(props.signId)
})

const candidates = computed(() => {
  void tick.value
  if (props.signId == null || investigatingCaseId.value == null) return []
  return listPathSignCandidates(props.signId)
})

watch(
  () => props.signId,
  () => {
    evidenceOpen.value = false
    guardCaseId.value = null
    investigatingCaseId.value = null
    actionMessage.value = ''
    tick.value += 1
  },
)

const attribCardClass = computed(() => {
  const kind = view.value?.attribution.kind
  if (kind === 'version-bound' || kind === 'path-unique') return 'attr-ok'
  return 'attr-warn'
})
const attributionBadgeClass = computed(() => {
  const kind = view.value?.attribution.kind
  return kind === 'version-bound' || kind === 'path-unique' ? 'badge-green' : 'badge-yellow'
})

function kindLabel(kind: AttributionKind): string {
  switch (kind) {
    case 'version-bound': return '版本标签匹配'
    case 'path-unique': return '路径唯一归属'
    case 'ambiguous': return '归属待确定'
    case 'tag-unresolved': return '标签版本失配'
    case 'path-missing': return '路径无产物'
    default: return kind
  }
}

function caseBadgeClass(status: string): string {
  if (status === '待重新受理') return 'badge-red'
  if (status === '已办结') return 'badge-green'
  return 'badge-blue'
}

function resultBadgeClass(result: string): string {
  if (result === '通过') return 'badge-green'
  if (result === '未通过') return 'badge-red'
  if (result === '警告') return 'badge-yellow'
  return 'badge-gray'
}

function refresh() {
  tick.value += 1
  emit('changed')
}

function toggleInvestigate(caseId: string) {
  investigatingCaseId.value = investigatingCaseId.value === caseId ? null : caseId
  tick.value += 1
}

function pickActualSign(caseId: string, selectedSignId: number) {
  const result = investigateActualSign(caseId, selectedSignId)
  messageOk.value = result.ok
  actionMessage.value = result.message
  if (result.ok) {
    investigatingCaseId.value = null
    refresh()
  }
}

function reaccept(caseId: string) {
  const result = reacceptReview(caseId)
  messageOk.value = result.ok
  actionMessage.value = result.message
  if (result.ok) refresh()
}

function openArtifact(id: number) {
  emit('open-artifact', id)
  emit('close')
  void router.push(`/artifact/${id}`)
}

function backToArtifacts() {
  emit('close')
  void router.push('/artifact')
}
</script>

<style scoped>
.modal-backdrop { z-index: 45; }
.dialog-wide { width: min(860px, 100%); }
.dlg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.dlg-head h3 { margin: 0 0 4px; }
.dlg-sub { margin: 0; font-size: 12.5px; color: var(--muted, #50665e); }
.attr-card { border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; border: 1px solid var(--border, #cfdbd5); background: #fff; }
.attr-ok { background: #f0fdf4; border-color: #86d5a6; }
.attr-warn { background: #fffdf5; border-color: #e7c98a; }
.attr-row { display: flex; gap: 12px; align-items: center; font-size: 13px; margin-bottom: 6px; flex-wrap: wrap; }
.attr-label { width: 96px; flex-shrink: 0; color: var(--muted, #50665e); font-size: 12px; }
.attr-basis { margin: 6px 0 4px; font-size: 13px; font-weight: 600; line-height: 1.6; }
.attr-hint { margin: 0; font-size: 12.5px; color: #64748b; line-height: 1.6; }
.attr-evidence { margin: 8px 0 0; padding: 8px 10px; background: #f1f5f9; border-radius: 8px; font-size: 12.5px; line-height: 1.6; }
.dlg-section { margin-bottom: 16px; }
.dlg-section h4 { margin: 0 0 8px; font-size: 14px; color: #344e40; }
.section-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.artifact-ref-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.artifact-ref-list li { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12.5px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
.mono { font-family: 'IBM Plex Mono', monospace; word-break: break-all; }
.muted { color: var(--muted, #50665e); font-size: 12.5px; }
.review-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; margin-bottom: 10px; background: #fff; }
.review-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
.event-list { list-style: none; margin: 0 0 10px; padding: 0; max-height: 170px; overflow-y: auto; }
.event-item { display: flex; gap: 10px; font-size: 12.5px; line-height: 1.6; padding: 4px 0; border-bottom: 1px dashed #eef2f0; }
.event-at { flex-shrink: 0; color: #94a3b8; font-family: monospace; font-size: 11.5px; padding-top: 1px; }
.review-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.investigate-box { margin-top: 10px; padding: 10px; border: 1px dashed #d97706; border-radius: 8px; background: #fffbeb; }
.candidate-row { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap; border-top: 1px solid #f3e3c3; padding: 8px 0; }
.candidate-row > div { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12.5px; }
.dlg-message { font-size: 13px; line-height: 1.6; margin: 0 0 10px; }
.ok-text { color: #166534; }
.error-text { color: #b42318; }
.dlg-footer { justify-content: space-between; }
.badge { font-size: 11px; }
</style>
