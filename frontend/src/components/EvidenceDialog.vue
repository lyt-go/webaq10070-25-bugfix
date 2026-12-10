<template>
  <div v-if="open && signId != null && sign" class="modal-backdrop" data-testid="evidence-dialog" @click.self="emit('close')">
    <div class="modal" role="dialog" aria-modal="true" aria-label="补录签名证据">
      <h3>补录签名证据</h3>
      <p class="ev-lead">
        为签名 <strong>{{ sign['稿件标识'] ?? `#${signId}` }}</strong>（{{ sign['签名对象'] }}）补录后续到达的证据。
        若证据能确定编译版本，归属引擎会把它绑定到同路径对应版本，并据此处置已开始的复核；
        无法确定归属时，记录仍保留为历史材料，不会阻断本批其他已证实版本。
      </p>

      <form @submit.prevent="submit">
        <label class="create-field">
          <span>证据确定的编译版本（可选，semver，如 2.4.0）</span>
          <input v-model="form.version" data-testid="evidence-version" placeholder="留空表示证据不能确定版本" />
        </label>
        <label class="create-field">
          <span>证据来源（可选）</span>
          <input v-model="form.source" data-testid="evidence-source" placeholder="如 CI 构建日志 / 签名证书链 / 补录构建清单" />
        </label>
        <label class="create-field">
          <span>证据说明（必填）</span>
          <textarea v-model="form.evidence" rows="4" data-testid="evidence-text" placeholder="记录证据内容、可证明的产物版本与来源材料" />
        </label>
        <label class="create-field">
          <span>证据指向的实际签名稿件标识（可选）</span>
          <input v-model="form.actualSignCode" data-testid="evidence-actual-sign" placeholder="如 SIGN-0009；证据表明本次实际采用的是另一条签名时填写" />
        </label>

        <p v-if="message" class="ev-message" :class="ok ? 'ok-text' : 'error-text'" data-testid="evidence-result-message">{{ message }}</p>

        <div class="page-actions">
          <button type="button" class="btn" @click="emit('close')">取消</button>
          <button type="submit" class="btn primary" data-testid="evidence-submit" :disabled="submitting">
            {{ submitting ? '提交中…' : '提交补录证据' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { listRows } from '@/data/local-store'
import { supplementSignEvidence } from '@/api/sign-association-service'

const props = defineProps<{ signId: number | null; open?: boolean }>()
const emit = defineEmits<{ close: []; changed: [] }>()

const form = reactive({ version: '', source: '', evidence: '', actualSignCode: '' })
const submitting = ref(false)
const message = ref('')
const ok = ref(false)
const tick = ref(0)

const sign = computed(() => {
  void tick.value
  if (props.signId == null) return undefined
  return listRows('sign').find((r) => Number(r.id) === Number(props.signId))
})

function resetForm() {
  form.version = ''
  form.source = ''
  form.evidence = ''
  form.actualSignCode = ''
  message.value = ''
  ok.value = false
  tick.value += 1
}

watch(
  () => props.signId,
  () => resetForm(),
)
watch(
  () => props.open,
  (isOpen) => { if (isOpen) resetForm() },
)

function submit() {
  if (props.signId == null) return
  submitting.value = true
  message.value = ''
  try {
    const result = supplementSignEvidence(props.signId, {
      version: form.version,
      source: form.source,
      evidence: form.evidence,
      actualSignCode: form.actualSignCode,
    })
    ok.value = result.ok
    message.value = result.message
    if (result.ok) {
      tick.value += 1
      emit('changed')
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.modal-backdrop { z-index: 70; }
.ev-lead { font-size: 13px; line-height: 1.7; color: #50665e; margin: 8px 0 14px; }
.create-field textarea { width: 100%; box-sizing: border-box; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; font: inherit; resize: vertical; }
.ev-message { font-size: 13px; line-height: 1.6; margin: 0 0 10px; }
.ok-text { color: #166534; }
.error-text { color: #b42318; }
.page-actions { justify-content: flex-end; flex-wrap: wrap; }
</style>
