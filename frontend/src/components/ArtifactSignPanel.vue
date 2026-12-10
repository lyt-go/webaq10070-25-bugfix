<template>
  <div class="artifact-sign-panel" data-testid="artifact-sign-panel">
    <div v-if="!view" class="empty-state">找不到该产物版本，请返回产物列表重新选择。</div>
    <template v-else>
      <header class="asp-head">
        <div>
          <h3 class="asp-title">产物版本的签名结果</h3>
          <p class="asp-path mono" data-testid="asp-path">{{ view.artifact['产物路径'] }}</p>
          <p class="asp-meta">
            <span class="badge badge-blue" data-testid="asp-version">编译版本 {{ view.artifact['编译版本'] || '未标注' }}</span>
            <span class="badge" :class="locked ? 'badge-gray' : 'badge-yellow'">{{ view.artifact.status }}</span>
            <span v-if="locked" class="badge badge-green" data-testid="asp-locked">该版结论已完成，后续归属判断不会改写</span>
          </p>
        </div>
        <button type="button" class="btn ghost" data-testid="asp-back-list" @click="goArtifactList">返回产物列表</button>
      </header>

      <div class="verdict-banner" :class="view.links.verified ? 'vb-ok' : hasUnresolved ? 'vb-warn' : 'vb-none'" data-testid="asp-verdict">
        <template v-if="view.links.verified">
          <strong>本版本已具备有效签名核验依据：</strong>
          <span v-for="b in view.links.basis" :key="b.signId" class="basis-chip" data-testid="asp-basis">
            {{ b.signCode || `SIGN #${b.signId}` }}（{{ b.artifactVersion }}，{{ b.result }}）
          </span>
        </template>
        <template v-else-if="hasUnresolved">
          <strong>本版本暂无「确实有效」的签名依据。</strong>
          <span>同路径存在缺少版本标签或归属失配的历史签名，核验入口不会把它们认作本版材料；可在下方针对本版本发起查证或补录证据。</span>
        </template>
        <template v-else-if="view.links.related.length">
          <strong>同路径签名均归属其他编译版本，本版本没有自己的有效核验材料。</strong>
          <span>查看一个版本时只认可该版（路径 + 编译版本）确实有效的记录，不需要、也不应借用其他版本的检查资源。</span>
        </template>
        <template v-else>
          <strong>本版本尚未关联签名验证记录。</strong>
          <span>请先在签名验证模块登记该版本（路径 + 编译版本）的签名。</span>
        </template>
      </div>

      <section class="asp-section" data-testid="valid-materials-section">
        <h4>① 该版本有效核验材料（仅认可路径与编译版本均匹配的记录）</h4>
        <p v-if="!view.links.own.length" class="section-empty">没有严格归属到本版本的签名记录。</p>
        <article v-for="attr in view.links.own" :key="attr.signId" class="sign-card" :data-testid="`valid-sign-${attr.signId}`">
          <div class="sign-card-main">
            <div class="sign-card-title">
              <strong>{{ attr.signCode || `SIGN #${attr.signId}` }}</strong>
              <span class="badge" :class="resultBadgeClass(attr.result)">{{ attr.result || '未知结果' }}</span>
              <span class="badge" :class="attr.kind === 'version-bound' ? 'badge-green' : 'badge-blue'">{{ kindLabel(attr.kind) }}</span>
              <span class="badge badge-gray">{{ attr.status || '草稿' }}</span>
            </div>
            <p class="sign-basis">{{ attr.basis }}</p>
            <p class="sign-hint">{{ attr.hint }}</p>
            <ReviewCaseList :cases="casesForSign(attr.signId)" @continue="guardCaseId = $event" />
          </div>
          <div class="sign-card-actions">
            <button
              type="button"
              class="btn primary"
              :data-testid="`verify-sign-${attr.signId}`"
              :disabled="actionBusy === attr.signId"
              @click="verify(attr.signId)"
            >
              {{ actionBusy === attr.signId ? '核验中…' : '核验该签名' }}
            </button>
            <button type="button" class="link" :data-testid="`open-sign-dialog-${attr.signId}`" @click="emit('open-sign', attr.signId)">查看签名详情 / 补录证据</button>
          </div>
        </article>
      </section>

      <section class="asp-section" data-testid="unresolved-materials-section">
        <h4>② 同路径历史签名与归属待定材料（补证前只能查阅原历史记录）</h4>
        <p v-if="!view.links.related.length" class="section-empty">同路径没有其他签名记录。</p>
        <article
          v-for="attr in view.links.related"
          :key="attr.signId"
          class="sign-card"
          :class="{ 'sign-card-unresolved': !attr.attributed }"
          :data-testid="`related-sign-${attr.signId}`"
        >
          <div class="sign-card-main">
            <div class="sign-card-title">
              <strong>{{ attr.signCode || `SIGN #${attr.signId}` }}</strong>
              <span class="badge" :class="resultBadgeClass(attr.result)">{{ attr.result || '未知结果' }}</span>
              <span class="badge" :class="attr.attributed ? 'badge-blue' : 'badge-yellow'">{{ kindLabel(attr.kind) }}</span>
              <span v-if="attr.tagVersion" class="badge badge-gray">标签版本 {{ attr.tagVersion }}</span>
              <span v-else class="badge badge-yellow">无编译版本标签</span>
            </div>
            <p class="sign-basis">{{ attr.basis }}</p>
            <p class="sign-hint">{{ attr.hint }}</p>
            <ReviewCaseList :cases="casesForSign(attr.signId)" @continue="guardCaseId = $event" />
          </div>
          <div class="sign-card-actions">
            <button
              v-if="!existingOpenCase(attr.signId)"
              type="button"
              class="btn"
              :data-testid="`start-review-${attr.signId}`"
              @click="startReview(attr.signId)"
            >以此记录查证本版本</button>
            <button type="button" class="link" :data-testid="`open-sign-dialog-related-${attr.signId}`" @click="emit('open-sign', attr.signId)">签名详情 / 补录证据</button>
          </div>
        </article>
      </section>

      <section v-if="siblingVersions.length > 1" class="asp-section" data-testid="sibling-versions-section">
        <h4>③ 同路径的其他编译版本（切换查看，各自材料独立）</h4>
        <div class="sibling-list">
          <button
            v-for="sib in siblingVersions"
            :key="sib.id"
            type="button"
            class="sibling-chip"
            :class="{ active: sib.id === artifactId }"
            :data-testid="`sibling-version-${sib.id}`"
            @click="emit('switch-artifact', sib.id)"
          >
            {{ sib.version || '未标注' }} · {{ sib.code || `#${sib.id}` }} · {{ sib.status }}
          </button>
        </div>
      </section>

      <p v-if="actionMessage" class="asp-message" :class="messageOk ? 'ok-text' : 'error-text'" data-testid="asp-action-message">{{ actionMessage }}</p>
    </template>

    <TargetConfirmDialog :case-id="guardCaseId" @close="guardCaseId = null" @changed="refresh" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { listRows } from '@/data/local-store'
import {
  getArtifactSignView,
  startSignReview,
  verifyAttributedSign,
} from '@/api/sign-association-service'
import { isConclusionLocked, type AttributionKind } from '@/domain/sign-link'
import type { SignReviewCase } from '@/data/sign-review-store'
import TargetConfirmDialog from './TargetConfirmDialog.vue'
import ReviewCaseList from './ReviewCaseList.vue'

const props = defineProps<{ artifactId: number; refreshKey?: number }>()
const emit = defineEmits<{
  changed: []
  close: []
  'switch-artifact': [id: number]
  'open-sign': [signId: number]
}>()

const router = useRouter()
const tick = ref(0)
const guardCaseId = ref<string | null>(null)
const actionBusy = ref<number | null>(null)
const actionMessage = ref('')
const messageOk = ref(false)

// 父级在关联弹窗/队列动作后递增 refreshKey，驱动本面板重新读取派生数据。
watch(
  () => props.refreshKey,
  () => { tick.value += 1 },
)

const view = computed(() => {
  void tick.value
  return getArtifactSignView(props.artifactId)
})

const locked = computed(() => (view.value?.artifact ? isConclusionLocked(view.value.artifact) : false))
const hasUnresolved = computed(() => (view.value ? view.value.links.unresolved.length > 0 : false))

const siblingVersions = computed(() => {
  if (!view.value) return []
  const path = String(view.value.artifact['产物路径'] ?? '').trim()
  return listRows('artifact')
    .filter((a) => String(a['产物路径'] ?? '').trim() === path)
    .map((a) => ({ id: Number(a.id), version: String(a['编译版本'] ?? '').trim(), code: String(a['稿件标识'] ?? ''), status: String(a.status ?? '') }))
    .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))
})

function casesForSign(signId: number): SignReviewCase[] {
  return view.value?.cases.filter((c) => Number(c.signId) === signId) ?? []
}

function existingOpenCase(signId: number): boolean {
  return casesForSign(signId).some((c) => c.status !== '已办结')
}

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

function goArtifactList() {
  emit('close')
  void router.push('/artifact')
}

function verify(signId: number) {
  actionBusy.value = signId
  actionMessage.value = ''
  try {
    const result = verifyAttributedSign(props.artifactId, signId)
    messageOk.value = result.ok
    actionMessage.value = result.message
    if (result.ok) refresh()
  } finally {
    actionBusy.value = null
  }
}

function startReview(signId: number) {
  actionMessage.value = ''
  const result = startSignReview(signId, props.artifactId)
  messageOk.value = result.ok
  actionMessage.value = result.message
  if (result.ok) refresh()
}
</script>

<style scoped>
.artifact-sign-panel { display: flex; flex-direction: column; gap: 14px; }
.asp-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.asp-title { margin: 0 0 4px; font-size: 18px; }
.asp-path { margin: 0 0 6px; font-size: 13px; color: #344e40; word-break: break-all; }
.asp-meta { display: flex; gap: 8px; flex-wrap: wrap; margin: 0; }
.verdict-banner { border-radius: 10px; padding: 12px 14px; font-size: 13px; line-height: 1.7; display: flex; flex-direction: column; gap: 4px; }
.vb-ok { background: #dcfce7; border: 1px solid #86d5a6; color: #14532d; }
.vb-warn { background: #fef3c7; border: 1px solid #e7c98a; color: #78350f; }
.vb-none { background: #f1f5f9; border: 1px solid var(--border, #cfdbd5); color: #475569; }
.basis-chip { display: inline-block; background: rgba(255,255,255,.65); border-radius: 999px; padding: 2px 10px; font-weight: 600; }
.asp-section { border: 1px solid var(--border, #cfdbd5); border-radius: 10px; padding: 12px 14px; background: #fff; }
.asp-section h4 { margin: 0 0 10px; font-size: 14px; color: #344e40; }
.section-empty { font-size: 13px; color: var(--muted, #50665e); margin: 0; }
.sign-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 10px; display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
.sign-card:last-child { margin-bottom: 0; }
.sign-card-unresolved { background: #fffdf5; border-color: #e7c98a; }
.sign-card-title { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.sign-card-title strong { font-size: 14px; }
.sign-basis { margin: 0 0 4px; font-size: 12.5px; color: #334155; line-height: 1.6; }
.sign-hint { margin: 0; font-size: 12.5px; color: #64748b; line-height: 1.6; }
.sign-card-actions { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; flex-shrink: 0; }
.case-line { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; padding-top: 8px; border-top: 1px dashed #e2e8f0; font-size: 12.5px; color: #475569; }
.case-done { color: #166534; }
.sibling-list { display: flex; gap: 8px; flex-wrap: wrap; }
.sibling-chip { border: 1px solid var(--border, #cfdbd5); background: #fff; border-radius: 999px; padding: 6px 12px; font-size: 12.5px; cursor: pointer; }
.sibling-chip.active { background: #175849; border-color: #175849; color: #fff; font-weight: 700; }
.asp-message { font-size: 13px; margin: 0; line-height: 1.6; }
.ok-text { color: #166534; }
.error-text { color: #b42318; }
.badge { font-size: 11px; }
</style>
