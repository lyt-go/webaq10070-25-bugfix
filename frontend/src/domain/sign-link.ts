/**
 * 签名 ↔ 构建产物版本 的关联引擎（纯逻辑，不依赖 Vue / localStorage）。
 *
 * 核心原则（对应“同一路径两个编译版本 + 一条无版本标签历史签名”的缺陷）：
 * 1. 关联键是「规范化产物路径 + 编译版本」，不再用双向 includes 做模糊匹配，
 *    避免 `/dist/js/app.js` 错误命中 `/dist/js/app.abc123.js` 之类的前缀关系。
 * 2. 签名记录带「编译版本」标签时，只归属同路径下版本完全一致的产物行。
 * 3. 无版本标签的签名：
 *    - 同路径只有一个产物版本时，可按路径唯一归属（basis = path-unique）；
 *    - 同路径存在两个及以上产物版本时，归属状态为 ambiguous，
 *      不得作为其中任一版本「已核验」的依据，只能进入人工复核/补证流程。
 * 4. 归属结论只做只读推导；补证/复核动作可以更新签名标签与复核案件，
 *    但永远不会改写另一版本已经完成的产物结论。
 */
import type { EntryRow } from '@/data/types'

/** 签名记录上的编译版本标签字段（与构建产物的「编译版本」同名同义）。 */
export const FIELD_SIGN_VERSION = '编译版本'
/** 补录证据正文。 */
export const FIELD_EVIDENCE = '补录证据'
/** 补录证据来源（CI 日志 / 证书链 / 构建清单等）。 */
export const FIELD_EVIDENCE_SOURCE = '证据来源'
/** 补证时经办人指出的「本次实际采用的签名」稿件标识。 */
export const FIELD_ACTUAL_SIGN_CODE = '实际签名标识'
/** 复核案件在签名行上留下的最近目标产物 id（冗余便于外部夹具识别）。 */
export const FIELD_REVIEW_TARGET = '复核目标产物'

const SEMVER_RE = /^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$/

/** 兼容外部夹具可能使用的别名键。 */
function pickField(row: EntryRow, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key]
    if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim()
  }
  return ''
}

export function normalizePath(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, (m) => (m.length > 1 ? '/' : m))
}

export function isSemver(value: string): boolean {
  return SEMVER_RE.test(value.trim())
}

export function artifactPath(artifact: EntryRow): string {
  return normalizePath(artifact['产物路径'])
}

export function artifactVersion(artifact: EntryRow): string {
  return pickField(artifact, '编译版本', '版本')
}

export function signPath(sign: EntryRow): string {
  return normalizePath(sign['签名对象'])
}

export function signVersionTag(sign: EntryRow): string {
  return pickField(sign, FIELD_SIGN_VERSION, '版本标签', '版本')
}

export function signEvidence(sign: EntryRow): string {
  return pickField(sign, FIELD_EVIDENCE, '证据', '补证说明', '证据说明')
}

export function signCode(sign: EntryRow): string {
  return String(sign['稿件标识'] ?? '').trim()
}

export interface ArtifactVersionRef {
  id: number
  path: string
  version: string
  status: string
  code: string
}

export function toArtifactRef(artifact: EntryRow): ArtifactVersionRef {
  return {
    id: Number(artifact.id) || 0,
    path: artifactPath(artifact),
    version: artifactVersion(artifact),
    status: String(artifact.status ?? ''),
    code: String(artifact['稿件标识'] ?? '').trim(),
  }
}

export type AttributionKind =
  | 'version-bound' // 标签版本与某条同路径产物完全一致
  | 'path-unique' // 无标签，但同路径仅有一个产物版本
  | 'ambiguous' // 无标签，同路径有多个产物版本，归属无法自动确定
  | 'tag-unresolved' // 带标签，但同路径找不到该版本的产物
  | 'path-missing' // 签名对象路径在产物列表中不存在

export interface SignAttribution {
  signId: number
  signCode: string
  path: string
  tagVersion: string
  result: string
  status: string
  withdrawn: boolean
  hasEvidence: boolean
  kind: AttributionKind
  /** 确定归属的产物版本 id；ambiguous / unresolved 时为 null。 */
  artifactId: number | null
  artifactVersion: string | null
  /** 归属依据的人类可读说明。 */
  basis: string
  /** 同路径上的全部候选产物版本。 */
  candidates: ArtifactVersionRef[]
  /** 是否存在确定的版本归属（可进入该版本的核验入口）。 */
  attributed: boolean
  /**
   * 是否可作为「该版已核验」的有效材料：
   * 确定归属 + 验证结果通过 + 签名记录未撤回。
   */
  effective: boolean
  /** 给界面/调用方的处置提示。 */
  hint: string
}

export function artifactsByPath(artifacts: EntryRow[]): Map<string, ArtifactVersionRef[]> {
  const map = new Map<string, ArtifactVersionRef[]>()
  for (const artifact of artifacts) {
    const ref = toArtifactRef(artifact)
    if (!ref.path) continue
    const list = map.get(ref.path) ?? []
    list.push(ref)
    map.set(ref.path, list)
  }
  for (const list of map.values()) {
    list.sort((a, b) => String(a.version).localeCompare(String(b.version), undefined, { numeric: true }))
  }
  return map
}

export function attributeSign(sign: EntryRow, artifacts: EntryRow[]): SignAttribution {
  const path = signPath(sign)
  const tagVersion = signVersionTag(sign)
  const result = String(sign['验证结果'] ?? '').trim()
  const status = String(sign.status ?? '').trim()
  const withdrawn = status === '已撤回'
  const groups = artifactsByPath(artifacts)
  const candidates = path ? groups.get(path) ?? [] : []
  const base: Omit<SignAttribution, 'kind' | 'artifactId' | 'artifactVersion' | 'basis' | 'attributed' | 'effective' | 'hint'> = {
    signId: Number(sign.id) || 0,
    signCode: signCode(sign),
    path,
    tagVersion,
    result,
    status,
    withdrawn,
    hasEvidence: signEvidence(sign) !== '',
    candidates,
  }

  const make = (
    kind: AttributionKind,
    artifact: ArtifactVersionRef | null,
    basis: string,
    hint: string,
  ): SignAttribution => {
    const attributed = kind === 'version-bound' || kind === 'path-unique'
    const effective = attributed && result === '通过' && !withdrawn
    return {
      ...base,
      kind,
      artifactId: artifact ? artifact.id : null,
      artifactVersion: artifact ? artifact.version : null,
      basis,
      attributed,
      effective,
      hint,
    }
  }

  if (!path) {
    return make('path-missing', null, '签名对象路径为空', '签名对象缺少路径，无法关联任何产物版本。')
  }

  if (candidates.length === 0) {
    return make(
      'path-missing',
      null,
      `产物列表中不存在路径 ${path}`,
      '签名对象在产物列表中没有同路径记录，不能作为任何版本的核验依据。',
    )
  }

  if (tagVersion) {
    const exact = candidates.find((c) => c.version === tagVersion)
    if (exact) {
      return make(
        'version-bound',
        exact,
        `签名编译版本标签「${tagVersion}」与产物 ${exact.code || `#${exact.id}`}（${tagVersion}）一致`,
        result === '通过' && !withdrawn
          ? `该签名明确属于 ${tagVersion}，可作为此版本的有效核验材料。`
          : `该签名归属 ${tagVersion} 确定，但验证结果为「${result || '未知'}」${withdrawn ? '且记录已撤回' : ''}，不能算作已核验通过。`,
      )
    }
    return make(
      'tag-unresolved',
      null,
      `签名标签版本「${tagVersion}」在同路径产物中不存在（候选版本：${candidates.map((c) => c.version || '未标注').join('、')}）`,
      '版本标签与已登记产物对不上，需补录证据或更正标签后才能进入核验入口。',
    )
  }

  // 无编译版本标签的历史签名
  if (candidates.length === 1) {
    const only = candidates[0]
    return make(
      'path-unique',
      only,
      `签名无版本标签，但同路径仅有一个编译版本 ${only.version || '未标注'}（${only.code || `#${only.id}`}）`,
      '路径下只有一个版本，可按路径归属；仍建议补录编译版本标签。',
    )
  }

  const versions = candidates.map((c) => c.version || '未标注')
  return make(
    'ambiguous',
    null,
    `历史签名缺少编译版本标签，同路径存在 ${candidates.length} 个版本（${versions.join('、')}），无法自动确定归属`,
    '归属待确定：补证前只能查阅原历史记录或针对具体版本发起人工查证，不能用它直接放行任一版本（尤其不能放行新版）。',
  )
}

export function attributeSigns(signs: EntryRow[], artifacts: EntryRow[]): SignAttribution[] {
  return signs.map((sign) => attributeSign(sign, artifacts))
}

export interface ArtifactSignLinks {
  artifact: ArtifactVersionRef
  /** 严格归属到当前产物版本的签名（version-bound / path-unique）。 */
  own: SignAttribution[]
  /** 同路径但不归属当前版本的签名：其他版本的确定签名 + 归属待定/标签失配记录。 */
  related: SignAttribution[]
  /** 同路径全部签名归属视图（按 signId 排序）。 */
  allOnPath: SignAttribution[]
  /** 当前版本是否存在有效（通过且未撤回）的严格归属签名。 */
  verified: boolean
  /** 作为有效依据的签名（可能多条）。 */
  basis: SignAttribution[]
  /** 同路径上归属待定的签名（无标签多版本 / 标签失配 / 路径缺失）。 */
  unresolved: SignAttribution[]
}

export function linksForArtifact(artifact: EntryRow, signs: EntryRow[], artifacts: EntryRow[]): ArtifactSignLinks {
  const ref = toArtifactRef(artifact)
  const attrs = attributeSigns(signs, artifacts).filter((a) => a.path === ref.path)
  const own = attrs
    .filter((a) => a.artifactId === ref.id)
    .sort((a, b) => a.signId - b.signId)
  const ownIds = new Set(own.map((a) => a.signId))
  const related = attrs.filter((a) => !ownIds.has(a.signId)).sort((a, b) => a.signId - b.signId)
  const basis = own.filter((a) => a.effective)
  const unresolved = attrs.filter((a) => !a.attributed)
  return {
    artifact: ref,
    own,
    related,
    allOnPath: attrs.sort((a, b) => a.signId - b.signId),
    verified: basis.length > 0,
    basis,
    unresolved,
  }
}

export interface ArtifactAssociationStats {
  /** 参与统计的产物版本行数。 */
  artifactCount: number
  /** 与这些产物同路径的去重签名记录数（修复后的「关联签名验证数」）。 */
  pathMatchedSignCount: number
  /** 严格建立的 产物版本↔签名 归属链接数。 */
  strictLinkCount: number
  /** 已具备有效核验依据的产物版本数。 */
  verifiedVersionCount: number
  /** 同路径归属待定的去重签名数。 */
  unresolvedSignCount: number
  /** 至少有一条严格归属签名的产物版本数。 */
  linkedVersionCount: number
}

/**
 * 列表页关联计数：按「签名记录去重」统计同路径关联，
 * 不再按产物行数重复计数（同一路径两个版本 + 一条签名 => 1 而不是 2）。
 */
export function artifactAssociationStats(artifacts: EntryRow[], signs: EntryRow[]): ArtifactAssociationStats {
  const pathSet = new Set(artifacts.map(((a) => artifactPath(a))).filter(Boolean))
  const pathSigns = signs.filter((s) => pathSet.has(signPath(s)))
  const pathSignIds = new Set(pathSigns.map((s) => Number(s.id) || 0))
  const attrs = attributeSigns(pathSigns, artifacts)
  let strictLinkCount = 0
  let verifiedVersionCount = 0
  let linkedVersionCount = 0
  const unresolvedIds = new Set<number>()
  for (const artifact of artifacts) {
    const links = linksForArtifact(artifact, signs, artifacts)
    if (links.own.length > 0) linkedVersionCount += 1
    if (links.verified) verifiedVersionCount += 1
    strictLinkCount += links.own.length
    for (const u of links.unresolved) unresolvedIds.add(u.signId)
  }
  return {
    artifactCount: artifacts.length,
    pathMatchedSignCount: pathSignIds.size,
    strictLinkCount,
    verifiedVersionCount,
    unresolvedSignCount: unresolvedIds.size,
    linkedVersionCount,
  }
}

/** 找到某条签名在同路径产物候选中的归属（服务层补证后复用）。 */
export function resolveAttribution(sign: EntryRow, artifacts: EntryRow[]): SignAttribution {
  return attributeSign(sign, artifacts)
}

/** 判断产物版本的完成结论是否已锁定（已确认的版本结论不允许被后续判断改写）。 */
export function isConclusionLocked(artifact: EntryRow): boolean {
  return String(artifact.status ?? '').trim() === '已确认'
}
