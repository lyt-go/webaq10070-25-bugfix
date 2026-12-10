/**
 * 签名关联审查服务：把版本关联引擎、复核案件存储与统一动作流转串起来。
 *
 * 所有跨模块写操作都经过这里，保证：
 * - 从某个产物版本进入的「核验入口」只接受严格归属该版本的签名；
 * - 无版本标签的历史签名只能发起/继续针对具体版本的人工查证，
 *   提交前必须核对实际目标（TargetConfirmDialog 要求 targetConfirmed）；
 * - 补录证据后按引擎重新确定归属，并驱动复核案件进入
 *   「归属一致 / 目标不一致需重新受理 / 仍无法确定」三种处置；
 * - 归属无法确定的记录不产生任何全局阻断，其他版本的核验与流转照常；
 * - 签名侧的补证/复核不会写产物行，另一版本已完成的结论保持不变。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import { runAction } from './local-service'
import {
  FIELD_ACTUAL_SIGN_CODE,
  FIELD_EVIDENCE,
  FIELD_EVIDENCE_SOURCE,
  FIELD_REVIEW_TARGET,
  FIELD_SIGN_VERSION,
  artifactAssociationStats,
  artifactPath,
  artifactVersion,
  attributeSign,
  isSemver,
  linksForArtifact,
  signCode,
  type SignAttribution,
} from '@/domain/sign-link'
import {
  appendReviewEvent,
  createReviewCase,
  listReviewCases,
  openReviewCaseForPair,
  reviewCasesForSign,
  saveReviewCases,
  updateReviewCase,
  type SignReviewCase,
} from '@/data/sign-review-store'

export interface ArtifactSignView {
  artifact: EntryRow
  links: ReturnType<typeof linksForArtifact>
  cases: SignReviewCase[]
  stats: ReturnType<typeof artifactAssociationStats>
}

export interface SignAttributionView {
  sign: EntryRow
  attribution: SignAttribution
  cases: SignReviewCase[]
  siblingArtifacts: EntryRow[]
}

export interface EvidenceInput {
  version?: string
  evidence: string
  source?: string
  actualSignCode?: string
  operator?: string
}

export interface EvidenceResult extends ActionResult {
  resolution: 'confirmed-target' | 'target-mismatch' | 'actual-sign-mismatch' | 'unresolved' | 'none'
  attributionKind?: string
  caseIds: string[]
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function appendAudit(operator: string, actionName: string, detail: string, code?: string): void {
  const rows = listRows('audit')
  const id = Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
  const day = today()
  const row: EntryRow = {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    操作人: operator || '经办人',
    操作名称: actionName,
    操作时刻: day,
    稿件标识: code ?? `AUDI-${String(id).padStart(4, '0')}`,
    经手编辑: operator || '经办人',
    登记日期: day,
    备注: detail,
  }
  saveRows('audit', [...rows, row])
}

function findArtifact(artifactId: number): EntryRow | undefined {
  return listRows('artifact').find((r) => Number(r.id) === Number(artifactId))
}

function findSign(signId: number): EntryRow | undefined {
  return listRows('sign').find((r) => Number(r.id) === Number(signId))
}

/** 产物列表页关联计数（供 WorkbenchView 跨模块面板使用）。 */
export function getArtifactAssociationStats(artifactRows?: EntryRow[]) {
  const rows = artifactRows ?? listRows('artifact')
  return artifactAssociationStats(rows, listRows('sign'))
}

/** 单个产物版本的签名结果视图：有效材料 / 同路径历史记录 / 复核案件。 */
export function getArtifactSignView(artifactId: number): ArtifactSignView | null {
  const artifact = findArtifact(artifactId)
  if (!artifact) return null
  const artifacts = listRows('artifact')
  const signs = listRows('sign')
  const links = linksForArtifact(artifact, signs, artifacts)
  const cases = listReviewCases().filter((c) => Number(c.artifactId) === Number(artifactId))
  return {
    artifact,
    links,
    cases,
    stats: artifactAssociationStats(artifacts, signs),
  }
}

/** 单条签名的归属视图 + 相关复核案件。 */
export function getSignAttributionView(signId: number): SignAttributionView | null {
  const sign = findSign(signId)
  if (!sign) return null
  const artifacts = listRows('artifact')
  const attribution = attributeSign(sign, artifacts)
  const siblingArtifacts = artifacts.filter((a) => artifactPath(a) === attribution.path)
  return { sign, attribution, cases: reviewCasesForSign(signId), siblingArtifacts }
}

/** 复核队列（仅返回记录仍存在的案件，按更新时间倒序）。 */
export function getReviewQueue(): Array<{ case: SignReviewCase; sign?: EntryRow; artifact?: EntryRow }> {
  return listReviewCases()
    .map((c) => ({ case: c, sign: findSign(c.signId), artifact: findArtifact(c.artifactId) }))
    .filter((item) => item.sign && item.artifact)
    .sort((a, b) => (a.case.updatedAt < b.case.updatedAt ? 1 : -1))
}

/**
 * 从产物版本的核验入口直接执行签名验证。
 * 关键闸门：签名必须严格归属该产物版本，否则拒绝（UI 也不会给出入口）。
 */
export function verifyAttributedSign(artifactId: number, signId: number, operator = '经办人'): ActionResult {
  const view = getArtifactSignView(artifactId)
  if (!view) return { ok: false, message: '没有找到对应的构建产物版本' }
  const attr = view.links.own.find((a) => a.signId === Number(signId))
  const sign = findSign(signId)
  if (!sign) return { ok: false, message: '没有找到对应的签名验证记录' }
  if (!attr) {
    const onPath = view.links.allOnPath.find((a) => a.signId === Number(signId))
    return {
      ok: false,
      message: onPath
        ? `签名 ${signCode(sign)} 与产物版本 ${artifactVersion(view.artifact) || '未标注'} 没有确定归属（${onPath.basis}）；请先补录证据或针对该版本发起查证，不能作为本版核验依据`
        : `签名 ${signCode(sign)} 不属于该产物版本，核验入口只认可该版确实有效的材料`,
    }
  }
  const result = runAction('sign', Number(signId), '验证签名')
  if (result.ok) {
    appendAudit(
      operator,
      '签名验证',
      `从产物 ${view.artifact['稿件标识'] ?? `#${artifactId}`}（${artifactPath(view.artifact)} @ ${artifactVersion(view.artifact) || '未标注'}）核验签名 ${signCode(sign)}（${attr.kind}）：${String(sign['验证结果'] ?? '')}`,
      signCode(sign) || `SIGN-${String(signId).padStart(4, '0')}`,
    )
  }
  return result
}

/** 审核人用某条（通常无标签的历史）签名针对某个具体产物版本开始查证。 */
export function startSignReview(signId: number, artifactId: number, operator?: string): ActionResult & { caseId?: string } {
  const sign = findSign(signId)
  const artifact = findArtifact(artifactId)
  if (!sign || !artifact) return { ok: false, message: '签名记录或产物版本不存在，无法发起查证' }
  const existing = openReviewCaseForPair(signId, artifactId)
  if (existing) {
    return { ok: true, message: `该查证已在进行：复核案件 ${existing.id}（${existing.status}）`, caseId: existing.id }
  }
  const c = createReviewCase({
    signId,
    artifact,
    operator: operator || String(artifact['经手编辑'] ?? '') || '经办人',
    eventMessage: `经办人${operator?.trim() || String(artifact['经手编辑'] ?? '').trim() || '经办人'}使用签名 ${signCode(sign) || `#${signId}`} 开始查证产物 ${artifact['稿件标识'] ?? `#${artifactId}`}（${artifactVersion(artifact) || '未标注'}）。`,
  })
  // 在签名行留下最近复核目标，方便数据层/外部夹具识别。
  const signRows = listRows('sign')
  const idx = signRows.findIndex((r) => Number(r.id) === Number(signId))
  if (idx >= 0) {
    signRows[idx] = { ...signRows[idx], [FIELD_REVIEW_TARGET]: String(artifactId) }
    saveRows('sign', [...signRows])
  }
  appendAudit(
    operator || String(artifact['经手编辑'] ?? '') || '经办人',
    '发起签名复核',
    `针对产物 ${artifact['稿件标识'] ?? `#${artifactId}`}（${artifactPath(artifact)} @ ${artifactVersion(artifact) || '未标注'}）开始查证签名 ${signCode(sign) || `#${signId}`}，案件 ${c.id}`,
    c.id,
  )
  return { ok: true, message: `已发起查证：复核案件 ${c.id}`, caseId: c.id }
}

/**
 * 补录证据：更新签名的版本标签/证据文本，并据此重算归属、驱动复核案件处置。
 * 本函数只写 sign 行与 review 案件/审计，绝不写 artifact 行。
 */
export function supplementSignEvidence(signId: number, input: EvidenceInput): EvidenceResult {
  const sign = findSign(signId)
  if (!sign) return { ok: false, message: '没有找到对应的签名验证记录', resolution: 'none', caseIds: [] }
  const evidence = input.evidence.trim()
  if (!evidence) return { ok: false, message: '请填写补录证据说明（来源、材料或结论依据）', resolution: 'none', caseIds: [] }
  const version = input.version?.trim() ?? ''
  if (version && !isSemver(version)) {
    return { ok: false, message: '证据确定的编译版本需符合 semver 格式，如 2.4.0；无法确定可留空', resolution: 'none', caseIds: [] }
  }
  const operator = input.operator?.trim() || String(sign['经手编辑'] ?? '').trim() || '经办人'

  // 1) 落盘补录证据与（可能首次确定的）版本标签。
  const signRows = listRows('sign')
  const idx = signRows.findIndex((r) => Number(r.id) === Number(signId))
  const updatedSign: EntryRow = { ...sign }
  updatedSign[FIELD_EVIDENCE] = evidence
  if (input.source?.trim()) updatedSign[FIELD_EVIDENCE_SOURCE] = input.source.trim()
  if (version) updatedSign[FIELD_SIGN_VERSION] = version
  if (input.actualSignCode?.trim()) updatedSign[FIELD_ACTUAL_SIGN_CODE] = input.actualSignCode.trim()
  updatedSign['证据登记日期'] = today()
  signRows[idx] = updatedSign
  saveRows('sign', [...signRows])

  // 2) 用更新后的数据重算归属。
  const artifacts = listRows('artifact')
  const attribution = attributeSign(updatedSign, artifacts)

  // 3) 逐个处理该签名上未办结的复核案件。
  const cases = reviewCasesForSign(signId).filter((c) => c.status !== '已办结')
  const caseIds: string[] = []
  let resolution: EvidenceResult['resolution'] = 'unresolved'
  let firstMessage = ''

  for (const c of cases) {
    caseIds.push(c.id)
    const targetArtifact = findArtifact(c.artifactId)
    const targetVersion = targetArtifact ? artifactVersion(targetArtifact) : c.version
    const evidenceSummary = `补录证据${version ? `确定编译版本 ${version}` : '未给出确定版本'}${input.source?.trim() ? `（来源：${input.source.trim()}）` : ''}：${evidence}`

    // 3a) 证据指出了实际采用的是另一条签名 -> 原复核需要查清/重新受理。
    if (input.actualSignCode?.trim() && input.actualSignCode.trim() !== signCode(updatedSign)) {
      updateReviewCase(
        c.id,
        { status: '待重新受理', evidenceResolved: false, resolution: 'actual-sign-mismatch' },
        {
          type: 'evidence',
          message: `${evidenceSummary}；证据指向本次实际采用的签名 ${input.actualSignCode.trim()}，与当前记录 ${signCode(updatedSign) || `#${signId}`} 不一致，已标记需经办人查清实际采用的签名或重新受理复核。`,
        },
      )
      appendAudit(operator, '复核需重新受理', `案件 ${c.id}：补录证据指向实际签名 ${input.actualSignCode.trim()}，原查证对象 ${signCode(updatedSign) || `#${signId}`}（目标版本 ${targetVersion || '未标注'}）需经办人核查`, c.id)
      resolution = 'actual-sign-mismatch'
      firstMessage = `证据指向另一条签名 ${input.actualSignCode.trim()}：案件 ${c.id} 已转为「待重新受理」，请查清本次实际采用的签名`
      continue
    }

    // 3b) 证据把签名确定到某个版本，但与已开始复核的目标版本不一致。
    if (attribution.kind === 'version-bound' && attribution.artifactId != null) {
      if (Number(c.artifactId) !== Number(attribution.artifactId)) {
        updateReviewCase(
          c.id,
          { status: '待重新受理', evidenceResolved: false, resolution: 'target-mismatch' },
          {
            type: 'evidence',
            message: `${evidenceSummary}；归属引擎判定该签名属于版本 ${attribution.artifactVersion}（产物 #${attribution.artifactId}），与已开始复核的目标版本 ${targetVersion || '未标注'}（产物 #${c.artifactId}）不一致，需说明已开始的复核为何重新受理。`,
          },
        )
        appendAudit(operator, '复核需重新受理', `案件 ${c.id}：补证后归属版本 ${attribution.artifactVersion} 与复核目标 ${targetVersion} 不一致，需重新受理`, c.id)
        resolution = 'target-mismatch'
        firstMessage = `新证据确定签名属于 ${attribution.artifactVersion}，与原复核目标 ${targetVersion || '未标注'} 不一致：案件 ${c.id} 已转为「待重新受理」`
        continue
      }

      // 3c) 归属与复核目标一致 -> 证据补齐，案件可继续提交。
      updateReviewCase(
        c.id,
        { status: '查证中', evidenceResolved: true, resolution: 'confirmed-target' },
        {
          type: 'evidence',
          message: `${evidenceSummary}；归属引擎确认该签名属于复核目标版本 ${attribution.artifactVersion}，补证前的历史查阅结论现已有版本依据，可核对实际目标后继续提交。`,
        },
      )
      appendAudit(operator, '补录证据确认归属', `案件 ${c.id}：签名 ${signCode(updatedSign) || `#${signId}`} 经补证确定属于版本 ${attribution.artifactVersion}，与复核目标一致`, c.id)
      resolution = 'confirmed-target'
      firstMessage = `证据已确定 ${signCode(updatedSign) || `签名#${signId}`} 属于旧版 ${attribution.artifactVersion}，案件 ${c.id} 可在核对实际目标后继续提交`
      continue
    }

    // 3d) 证据仍不能确定归属：保留原历史记录与案件，不阻断其他版本。
    updateReviewCase(
      c.id,
      { status: '查证中', evidenceResolved: false, resolution: 'unresolved' },
      {
        type: 'evidence',
        message: `${evidenceSummary}；但仍无法确定该签名的编译版本归属（${attribution.basis}）。保留原历史记录供查阅，本记录不阻断本批其他已证实版本。`,
      },
    )
    appendAudit(operator, '补录证据归属待定', `案件 ${c.id}：补证后仍无法确定签名 ${signCode(updatedSign) || `#${signId}`} 的版本归属，继续保留原历史记录`, c.id)
    resolution = 'unresolved'
    firstMessage = '证据尚不能确定版本归属：案件保持「查证中」，该记录不会挡住本批其他已证实版本'
  }

  if (cases.length === 0) {
    // 没有进行中的案件（例如直接在签名页补证）：仅落盘证据并记录审计。
    appendAudit(operator, '补录签名证据', `签名 ${signCode(updatedSign) || `#${signId}`} 补录证据${version ? `，版本标签=${version}` : ''}；归属判定：${attribution.kind}（${attribution.basis}）`, signCode(updatedSign) || undefined)
    firstMessage = `证据已补录；归属判定为「${attribution.kind}」${attribution.artifactVersion ? `，确定版本 ${attribution.artifactVersion}` : '，仍待确定'}`
    if (attribution.kind === 'version-bound') resolution = 'confirmed-target'
  }

  return { ok: true, message: firstMessage || '证据已补录', resolution, attributionKind: attribution.kind, caseIds }
}

/**
 * 复核案件继续提交：必须先通过目标核对弹窗（targetConfirmed）。
 * 这里再做一次服务端闸门：案件目标与签名当前归属若明显冲突且证据未补齐，
 * 仍然允许提交「针对案件目标版本的人工复核结论」——因为案件本身就是人工归属主张；
 * 但 targetConfirmed 缺失一律拒绝，杜绝绕过产物列表核对直接提交。
 */
export function submitReviewAction(
  caseId: string,
  action: string,
  targetConfirmed: boolean,
  operator?: string,
): ActionResult {
  const c = listReviewCases().find((item) => item.id === caseId)
  if (!c) return { ok: false, message: `复核案件 ${caseId} 不存在` }
  if (!targetConfirmed) {
    return { ok: false, message: '请先从签名验证页面返回产物列表，核对这笔操作的实际目标（路径与编译版本）并确认' }
  }
  const sign = findSign(c.signId)
  const artifact = findArtifact(c.artifactId)
  if (!sign || !artifact) return { ok: false, message: '案件关联的签名或产物版本已不存在，请重新发起复核' }

  const result = runAction('sign', c.signId, action)
  if (!result.ok) return result
  const who = operator?.trim() || c.operator || '经办人'
  appendReviewEvent(c.id, {
    type: 'submit',
    message: `已核对实际目标：${artifactPath(artifact)} @ ${artifactVersion(artifact) || '未标注'}（${artifact['稿件标识'] ?? `#${artifact.id}`}），对签名 ${signCode(sign) || `#${c.signId}`} 执行「${action}」：${result.message}`,
  })
  appendAudit(who, `复核提交-${action}`, `案件 ${c.id}：核对目标 ${artifact['稿件标识'] ?? `#${artifact.id}`}（${artifactVersion(artifact) || '未标注'}）后对签名 ${signCode(sign) || `#${c.signId}`} 执行${action}`, c.id)
  if (action === '验证签名') {
    updateReviewCase(c.id, { status: '已办结', resolution: 'submitted', evidenceResolved: c.evidenceResolved }, {
      type: 'resolve',
      message: `复核结论已提交（验证签名 → 已确认），案件办结；该结论仅针对目标版本 ${c.version || '未标注'}。`,
    })
  }
  return { ok: true, message: `${result.message}；复核案件 ${c.id} 已记录本次目标核对` }
}

/** 经办人在「待重新受理」案件上启动实际签名核查；可选定真正采用的签名转入新案件。 */
export function investigateActualSign(caseId: string, selectedSignId?: number, operator?: string): ActionResult & { newCaseId?: string } {
  const c = listReviewCases().find((item) => item.id === caseId)
  if (!c) return { ok: false, message: `复核案件 ${caseId} 不存在` }
  const who = operator?.trim() || c.operator || '经办人'

  if (selectedSignId == null) {
    appendReviewEvent(c.id, { type: 'investigate', message: `经办人${who}开始查清本次实际采用的签名：列出同路径全部签名记录与归属依据。` })
    appendAudit(who, '查清实际采用签名', `案件 ${c.id}：启动对 ${c.path} 同路径签名的实际采用核查`, c.id)
    return { ok: true, message: '已启动实际签名核查，请在同路径签名列表中选定本次实际采用的记录' }
  }

  const selected = findSign(Number(selectedSignId))
  if (!selected) return { ok: false, message: '选定的签名记录不存在' }
  const artifact = findArtifact(c.artifactId)
  if (!artifact) return { ok: false, message: '原复核目标产物版本不存在' }
  const currentSign = findSign(c.signId)
  const currentLabel = currentSign ? signCode(currentSign) || `#${c.signId}` : `#${c.signId}`

  updateReviewCase(c.id, { status: '已办结', resolution: 'actual-sign-selected' }, {
    type: 'investigate',
    message: `经办人${who}查清本次实际采用的签名为 ${signCode(selected) || `#${selected.id}`}；原案件基于 ${currentLabel} 的复核终止，转入新案件。`,
  })
  const newCase = createReviewCase({
    signId: Number(selectedSignId),
    artifact,
    operator: who,
    eventMessage: `经办人${who}查清实际采用签名为 ${signCode(selected) || `#${selected.id}`}，针对产物 ${artifact['稿件标识'] ?? `#${artifact.id}`}（${artifactVersion(artifact) || '未标注'}）重新查证；由案件 ${c.id} 转入。`,
  })
  appendAudit(who, '查清实际采用签名', `案件 ${c.id} 查实实际采用 ${signCode(selected) || `#${selected.id}`}，已生成新复核案件 ${newCase.id}`, newCase.id)
  return { ok: true, message: `已按实际采用签名 ${signCode(selected) || `#${selected.id}`} 建立复核案件 ${newCase.id}`, newCaseId: newCase.id }
}

/** 经办人对「待重新受理」的案件执行重新受理（沿用原签名与目标，开新案件）。 */
export function reacceptReview(caseId: string, operator?: string): ActionResult & { newCaseId?: string } {
  const c = listReviewCases().find((item) => item.id === caseId)
  if (!c) return { ok: false, message: `复核案件 ${caseId} 不存在` }
  const sign = findSign(c.signId)
  const artifact = findArtifact(c.artifactId)
  if (!sign || !artifact) return { ok: false, message: '案件关联的签名或产物版本已不存在' }
  const who = operator?.trim() || c.operator || '经办人'

  updateReviewCase(c.id, { status: '已办结', resolution: 'reaccepted' }, {
    type: 'reaccept',
    message: `经办人${who}决定重新受理该复核：原案件 ${c.id} 归档，按当前证据与归属重新发起查证。`,
  })
  const newCase = createReviewCase({
    signId: c.signId,
    artifact,
    operator: who,
    eventMessage: `复核重新受理：承接案件 ${c.id}，继续针对 ${artifact['稿件标识'] ?? `#${artifact.id}`}（${artifactVersion(artifact) || '未标注'}）查证签名 ${signCode(sign) || `#${c.signId}`}。`,
  })
  appendAudit(who, '复核重新受理', `案件 ${c.id} 已重新受理为 ${newCase.id}（签名 ${signCode(sign) || `#${c.signId}`}，目标版本 ${c.version || '未标注'}）`, newCase.id)
  return { ok: true, message: `已重新受理：新复核案件 ${newCase.id}`, newCaseId: newCase.id }
}

/** 供界面展示：某条签名在同路径下可用于「查清实际采用签名」的候选列表。 */
export function listPathSignCandidates(signId: number): Array<{ sign: EntryRow; attribution: SignAttribution }> {
  const view = getSignAttributionView(signId)
  if (!view) return []
  const signs = listRows('sign')
  const artifacts = listRows('artifact')
  return signs
    .filter((s) => String(s['签名对象'] ?? '').trim() === view.attribution.path)
    .map((s) => ({ sign: s, attribution: attributeSign(s, artifacts) }))
    .sort((a, b) => Number(a.sign.id) - Number(b.sign.id))
}

export { listReviewCases, reviewCasesForSign }
