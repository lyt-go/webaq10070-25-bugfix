<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export-csv" type="button" @click="exportRows">
          导出CSV清单
        </button>
        <button class="btn" data-testid="export-json" type="button" @click="exportJSON">
          导出JSON
        </button>
        <button class="btn" data-testid="batch-confirm" type="button" @click="batchConfirmAll" :disabled="batchPending === 0">
          批量确认({{ batchPending }})
        </button>
        <button class="btn ghost" data-testid="batch-rollback" type="button" @click="batchRollbackAll" :disabled="confirmedCount === 0">
          批量撤回({{ confirmedCount }})
        </button>
      </div>
    </header>

    <details class="cross-module-panel" v-if="crossModuleData.length">
      <summary>跨模块关联数据</summary>
      <ul class="cross-list">
        <li v-for="(item, index) in crossModuleData" :key="item.label" :data-testid="`cross-item-${index}`">
          <strong>{{ item.label }}</strong>：<span class="cross-value" :data-testid="`cross-value-${item.label}`">{{ item.value }}</span>
        </li>
      </ul>
    </details>

    <SignReviewQueue
      v-if="meta.key === 'sign'"
      ref="reviewQueueRef"
      @open-sign="openSignDialog"
      @open-guard="openQueueGuard"
      @changed="reload"
    />

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th v-if="meta.key === 'artifact'" data-testid="artifact-assoc-col">签名关联</th>
          <th v-if="meta.key === 'sign'" data-testid="sign-attribution-col">版本归属 / 复核</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td v-if="meta.key === 'artifact'" class="assoc-cell">
            <button
              type="button"
              class="link assoc-open"
              :data-testid="`artifact-signs-${row.id}`"
              @click="openArtifactSigns(row)"
            >
              签名结果
              <span class="assoc-count" :data-testid="`artifact-sign-count-${row.id}`">{{ artifactRowSummary(row).total }}</span>
            </button>
            <span v-if="artifactRowSummary(row).valid > 0" class="badge badge-green" :data-testid="`artifact-valid-${row.id}`">有效{{ artifactRowSummary(row).valid }}</span>
            <span v-if="artifactRowSummary(row).unresolved > 0" class="badge badge-yellow" :data-testid="`artifact-unresolved-${row.id}`">待归属{{ artifactRowSummary(row).unresolved }}</span>
          </td>
          <td v-if="meta.key === 'sign'" class="assoc-cell">
            <span class="badge" :class="signAttributionBadge(row).cls" :data-testid="`sign-attribution-badge-${row.id}`">
              {{ signAttributionBadge(row).label }}
            </span>
            <button
              type="button"
              class="link assoc-open"
              :data-testid="`sign-attribution-${row.id}`"
              @click="openSignDialog(Number(row.id))"
            >归属与复核</button>
          </td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + (meta.key === 'artifact' || meta.key === 'sign' ? 3 : 2)" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <!-- 产物版本 → 该版本签名结果（关联修复的主入口） -->
    <div v-if="artifactPanelId != null" class="modal-backdrop assoc-modal-backdrop" data-testid="artifact-sign-modal" @click.self="closeArtifactSigns">
      <div class="modal modal-wide" role="dialog" aria-modal="true" aria-label="产物签名结果">
        <div class="modal-close-row">
          <button type="button" class="btn ghost" data-testid="artifact-sign-modal-close" @click="closeArtifactSigns">关闭</button>
        </div>
        <ArtifactSignPanel
          :artifact-id="artifactPanelId"
          :refresh-key="assocTick"
          @changed="onAssociationChanged"
          @close="closeArtifactSigns"
          @switch-artifact="(id) => (artifactPanelId = id)"
          @open-sign="openSignDialog"
        />
      </div>
    </div>

    <!-- 签名详情 / 版本归属 / 补证 / 复核处置 -->
    <SignAttributionDialog
      :sign-id="signDialogId"
      @close="signDialogId = null"
      @changed="onAssociationChanged"
      @open-artifact="openArtifactFromSign"
    />

    <!-- 复核队列直接发起的目标核对闸门 -->
    <TargetConfirmDialog :case-id="queueGuardCaseId" @close="queueGuardCaseId = null" @changed="onAssociationChanged" />

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  downloadAllJSON,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchConfirm,
  batchRollback,
} from '@/api/local-service'
import { listRows } from '@/data/local-store'
import { listReviewCases } from '@/data/sign-review-store'
import type { EntryRow } from '@/data/types'
import {
  artifactAssociationStats,
  attributeSign,
  linksForArtifact,
  type SignAttribution,
} from '@/domain/sign-link'
import ArtifactSignPanel from '@/components/ArtifactSignPanel.vue'
import SignAttributionDialog from '@/components/SignAttributionDialog.vue'
import SignReviewQueue from '@/components/SignReviewQueue.vue'
import TargetConfirmDialog from '@/components/TargetConfirmDialog.vue'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
// 关联数据/复核动作后自增，驱动关联计数与归属徽标重算。
const assocTick = ref(0)
const artifactPanelId = ref<number | null>(null)
const signDialogId = ref<number | null>(null)
const queueGuardCaseId = ref<string | null>(null)
const reviewQueueRef = ref<InstanceType<typeof SignReviewQueue> | null>(null)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const confirmedCount = computed(() => rows.value.filter(r => r.status === '已确认').length)
const batchPending = computed(() => rows.value.filter(r => r.status === '待确认').length)

// 跨模块关联数据展示
const crossModuleData = computed(() => {
  void assocTick.value
  const items: { label: string; value: string }[] = []
  try {
    if (meta.key === 'dep') {
      const vulnRows = listRows('vuln')
      const relatedCount = rows.value.filter(r => vulnRows.some(v => String(v['受影响包'] ?? '') === String(r['包名'] ?? ''))).length
      items.push({ label: '关联漏洞包数', value: String(relatedCount) })
      items.push({ label: '漏洞记录总数', value: String(vulnRows.length) })
    }
    if (meta.key === 'vuln') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'artifact') {
      const signRows = listRows('sign')
      // 修复点：按「签名记录去重 + 路径/版本精确归属」统计，
      // 同一路径两个编译版本共享一条无标签签名时只报告 1 条关联，而不是按产物行报 2。
      const stats = artifactAssociationStats(rows.value, signRows)
      items.push({ label: '关联签名验证数', value: String(stats.pathMatchedSignCount) })
      items.push({ label: '版本有效核验数', value: String(stats.verifiedVersionCount) })
      items.push({ label: '归属待确定签名', value: String(stats.unresolvedSignCount) })
    }
    if (meta.key === 'sign') {
      const artifactRows = listRows('artifact')
      const attrs = signAttributions.value
      const bound = attrs.filter(a => a.attributed).length
      const unresolved = attrs.filter(a => !a.attributed).length
      const reopen = listReviewCasesCount('待重新受理')
      items.push({ label: '构建产物数', value: String(artifactRows.length) })
      items.push({ label: '已按版本归属签名', value: String(bound) })
      items.push({ label: '归属待确定签名', value: String(unresolved) })
      items.push({ label: '待重新受理复核', value: String(reopen) })
    }
    if (meta.key === 'config') {
      const envRows = listRows('env_var')
      items.push({ label: '环境变量数', value: String(envRows.length) })
    }
    if (meta.key === 'license') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'monitor') {
      const alertCount = rows.value.filter(r => (Number(r['当前值']) || 0) > (Number(r['阈值']) || Infinity)).length
      items.push({ label: '告警项数', value: String(alertCount) })
    }
  } catch { /* ignore */ }
  return items
})

// 签名模块：全部签名的归属视图（供徽标与面板计数）。
const signAttributions = computed<SignAttribution[]>(() => {
  void assocTick.value
  if (meta.key !== 'sign') return []
  return listRows('sign').map((s) => attributeSign(s, listRows('artifact')))
})

function listReviewCasesCount(status?: string): number {
  const cases = listReviewCases()
  return status ? cases.filter((c) => c.status === status).length : cases.length
}

// 产物行内的签名关联摘要：total=同路径签名记录数，valid=本版有效依据数，unresolved=同路径归属待定数。
function artifactRowSummary(row: EntryRow): { total: number; valid: number; unresolved: number } {
  void assocTick.value
  const links = linksForArtifact(row, listRows('sign'), listRows('artifact'))
  return {
    total: links.allOnPath.length,
    valid: links.basis.length,
    unresolved: links.unresolved.length,
  }
}

function signAttributionBadge(row: EntryRow): { label: string; cls: string } {
  void assocTick.value
  const attr = attributeSign(row, listRows('artifact'))
  if (attr.kind === 'version-bound') return { label: `已绑定 ${attr.artifactVersion ?? ''}`, cls: 'badge-green' }
  if (attr.kind === 'path-unique') return { label: '路径唯一归属', cls: 'badge-blue' }
  if (attr.kind === 'ambiguous') return { label: '无标签·归属待确定', cls: 'badge-yellow' }
  if (attr.kind === 'tag-unresolved') return { label: '标签版本失配', cls: 'badge-red' }
  return { label: '路径无产物', cls: 'badge-gray' }
}

function openArtifactSigns(row: EntryRow) {
  artifactPanelId.value = Number(row.id)
}
function closeArtifactSigns() {
  artifactPanelId.value = null
}
function openSignDialog(signId: number) {
  signDialogId.value = signId
}
function openQueueGuard(caseId: string) {
  queueGuardCaseId.value = caseId
}
function openArtifactFromSign(id: number) {
  // 签名详情里选择某产物版本：关闭签名弹窗，打开工作台内的产物签名面板。
  signDialogId.value = null
  artifactPanelId.value = id
}
function onAssociationChanged() {
  assocTick.value += 1
  reviewQueueRef.value?.refresh()
  void reload()
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function exportJSON() {
  errorMessage.value = ''
  try { downloadAllJSON() } catch (error) { errorMessage.value = error instanceof Error ? error.message : 'JSON导出失败' }
}

async function batchConfirmAll() {
  errorMessage.value = ''
  try {
    const result = batchConfirm(meta.key)
    errorMessage.value = result.errors.length ? `批量确认：成功${result.processed}条，失败${result.failed}条` : `批量确认完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量确认失败' }
}

async function batchRollbackAll() {
  errorMessage.value = ''
  try {
    const result = batchRollback(meta.key)
    errorMessage.value = result.errors.length ? `批量撤回：成功${result.processed}条，失败${result.failed}条` : `批量撤回完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量撤回失败' }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    assocTick.value += 1
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    assocTick.value += 1
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>

<style scoped>
.assoc-cell {
  white-space: normal;
  overflow: visible;
  max-width: 260px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.assoc-open {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}
.assoc-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #e6ede7;
  color: #173c32;
  font-size: 12px;
  font-weight: 700;
}
.assoc-cell .badge { white-space: nowrap; }
.modal-wide {
  width: min(920px, 100%);
  max-height: 92vh;
  overflow-y: auto;
}
.modal-close-row {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}
.assoc-modal-backdrop { z-index: 30; }
</style>
