/**
 * 签名复核案件的本地持久化。
 *
 * 一条案件表示「某位经办人针对某条签名记录、某个具体产物版本发起的查证」。
 * 它是人工工作流状态，不是签名归属本身：无版本标签的历史签名即使有案件，
 * 也仍然是 ambiguous，不能自动成为任一版本的已核验依据。
 *
 * 与 entries 一样保存在浏览器 localStorage；键名独立，便于在不影响
 * 业务记录的情况下重置复核链路。
 */
import type { EntryRow } from './types'

const REVIEW_KEY = 'build-trace-desk:sign-reviews'

export type ReviewCaseStatus = '查证中' | '待重新受理' | '已办结'
export type ReviewResolution =
  | 'started'
  | 'confirmed-target'
  | 'target-mismatch'
  | 'actual-sign-mismatch'
  | 'unresolved'
  | 'submitted'
  | 'reaccepted'
  | 'actual-sign-selected'
  | 'superseded'
  | ''

export interface ReviewEvent {
  at: string
  type: 'start' | 'evidence' | 'submit' | 'investigate' | 'reaccept' | 'resolve' | 'note'
  message: string
}

export interface SignReviewCase {
  id: string
  signId: number
  artifactId: number
  path: string
  version: string
  status: ReviewCaseStatus
  /** 补录证据是否已把归属确定到本案件目标版本。 */
  evidenceResolved: boolean
  resolution: ReviewResolution
  operator: string
  startedAt: string
  updatedAt: string
  events: ReviewEvent[]
}

function nowStamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 示例场景的初始复核状态：同路径 /dist/js/portal.entry.js 的旧版 2.4.0 正在复核，
 * 经办人已用没有编译版本标签的历史签名 SIGN-0006 开始查证（见 seed.ts ARTF-0006/SIGN-0006）。
 */
export const SEED_REVIEW_CASES: SignReviewCase[] = [
  {
    id: 'REV-0001',
    signId: 6,
    artifactId: 6,
    path: '/dist/js/portal.entry.js',
    version: '2.4.0',
    status: '查证中',
    evidenceResolved: false,
    resolution: 'started',
    operator: '周岚',
    startedAt: '2025-12-09 10:15',
    updatedAt: '2025-12-09 10:15',
    events: [
      {
        at: '2025-12-09 10:15',
        type: 'start',
        message: '经办人周岚使用缺少编译版本标签的历史签名 SIGN-0006 开始查证旧版 ARTF-0006（2.4.0）；补证前仅可查阅原历史记录。',
      },
    ],
  },
]

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): SignReviewCase[] {
  const fallback = clone(SEED_REVIEW_CASES)
  if (typeof window === 'undefined' || !window.localStorage) return fallback
  const raw = window.localStorage.getItem(REVIEW_KEY)
  if (!raw) {
    window.localStorage.setItem(REVIEW_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as SignReviewCase[]
    if (!Array.isArray(parsed)) return fallback
    return parsed
  } catch {
    window.localStorage.setItem(REVIEW_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: SignReviewCase[] | null = null

export function listReviewCases(): SignReviewCase[] {
  if (cache === null) cache = readStorage()
  return cache
}

export function saveReviewCases(cases: SignReviewCase[]): void {
  cache = cases
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(REVIEW_KEY, JSON.stringify(cases))
  }
}

export function resetReviewCases(): SignReviewCase[] {
  const cases = clone(SEED_REVIEW_CASES)
  saveReviewCases(cases)
  return cases
}

export function nextReviewCaseId(cases: SignReviewCase[]): string {
  const max = cases.reduce((maxId, c) => {
    const n = Number(String(c.id).replace(/^REV-/, ''))
    return Number.isFinite(n) ? Math.max(maxId, n) : maxId
  }, 0)
  return `REV-${String(max + 1).padStart(4, '0')}`
}

export function reviewCasesForSign(signId: number): SignReviewCase[] {
  return listReviewCases()
    .filter((c) => Number(c.signId) === Number(signId))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))
}

export function openReviewCaseForPair(signId: number, artifactId: number): SignReviewCase | undefined {
  return listReviewCases().find(
    (c) => Number(c.signId) === Number(signId) && Number(c.artifactId) === Number(artifactId) && c.status !== '已办结',
  )
}

export function createReviewCase(input: {
  signId: number
  artifact: EntryRow
  operator?: string
  eventMessage?: string
}): SignReviewCase {
  const cases = listReviewCases()
  const stamp = nowStamp()
  const version = String(input.artifact['编译版本'] ?? '').trim()
  const path = String(input.artifact['产物路径'] ?? '').trim()
  const operator = input.operator?.trim() || '经办人'
  const draft: SignReviewCase = {
    id: nextReviewCaseId(cases),
    signId: Number(input.signId),
    artifactId: Number(input.artifact.id),
    path,
    version,
    status: '查证中',
    evidenceResolved: false,
    resolution: 'started',
    operator,
    startedAt: stamp,
    updatedAt: stamp,
    events: [
      {
        at: stamp,
        type: 'start',
        message: input.eventMessage ?? `经办人${operator}针对产物版本 ${version || '未标注'}（#${input.artifact.id}）开始查证签名 #${input.signId}。`,
      },
    ],
  }
  saveReviewCases([...cases, draft])
  return draft
}

export function appendReviewEvent(caseId: string, event: Omit<ReviewEvent, 'at'> & { at?: string }): SignReviewCase | undefined {
  const cases = listReviewCases()
  const target = cases.find((c) => c.id === caseId)
  if (!target) return undefined
  const stamped: ReviewEvent = { ...event, at: event.at ?? nowStamp() }
  target.events.push(stamped)
  target.updatedAt = stamped.at
  saveReviewCases(cases.map((c) => (c.id === caseId ? target : c)))
  return target
}

export function updateReviewCase(caseId: string, patch: Partial<SignReviewCase>, event?: Omit<ReviewEvent, 'at'>): SignReviewCase | undefined {
  const cases = listReviewCases()
  const target = cases.find((c) => c.id === caseId)
  if (!target) return undefined
  Object.assign(target, patch)
  target.updatedAt = nowStamp()
  if (event) target.events.push({ ...event, at: target.updatedAt })
  saveReviewCases(cases.map((c) => (c.id === caseId ? target : c)))
  return target
}

export function reviewStorageKey(): string {
  return REVIEW_KEY
}
