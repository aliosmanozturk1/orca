// Nerede Kaldım fork: the board server (jobs, ideas, brain dumps, transcription) and its shelving rules.
const DEFAULT_SERVER = 'https://mac-mini.olm-pyruvate.ts.net:8448'

export function boardServer(): string {
  return (localStorage.getItem('nk-server-url') || DEFAULT_SERVER).replace(/\/+$/, '')
}

export type Session = {
  tool: string
  machine: string
  id: string
  cwd: string
  title: string
  via?: string | null
  last_active?: number
  turns?: number
  /** The transcript file on its machine; Orca's own resume pins the account (e.g. ~/.codex-work) by it. */
  path?: string
}
export type Job = {
  key: string
  title: string
  where?: string
  next?: string
  done?: string[]
  state?: string
  scope?: string
  area?: string
  last_human?: number
  last_active?: number
  sessions?: Session[]
  manual?: boolean
}
export type Override = {
  lane?: Lane
  lane_at?: number
  scope?: string
  hidden?: boolean
  pinned?: boolean
  /** A name Ali gave the job; wins over the summary's. */
  title?: string
  notes?: { text: string; at: number }[]
}
export type Item = { key: string; title: string; note?: string; scope?: string; area?: string; created: number }
export type Idea = { id: string; text: string; created: number; done?: boolean; source?: string }
export type Move = { tool: string; mode: string; target: string; title?: string; env?: string | null }
export type Board = {
  moves?: Record<string, Move>
  projects: Job[]
  items: Item[]
  overrides: Record<string, Override>
  ideas: Idea[]
  generated_at?: number
}
export type Lane = 'simdi' | 'sirada' | 'rafta' | 'bitti'
export type PlanItem = {
  match: string | null
  title: string
  note: string
  area?: string
  scope?: string
  lane: Lane
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(
      boardServer() + path,
      body === undefined
        ? {}
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    )
  } catch (e) {
    throw new Error(`Pano sunucusuna ulaşılamadı: ${e instanceof Error ? e.message : String(e)}`)
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new Error(data.error || `Sunucu ${res.status} döndü`)
  return data as T
}

export const board = {
  state: () => request<Board>('/api/state'),
  addIdea: (text: string, source: string) => request<Idea>('/api/ideas', { text, source }),
  closeIdea: (id: string) => request<Idea>(`/api/ideas/${encodeURIComponent(id)}`, { done: true }),
  plan: (text: string) => request<{ items: PlanItem[] }>('/api/dump/plan', { text }),
  apply: (items: PlanItem[]) =>
    request<{ created: number; updated: number }>('/api/dump/apply', { items }),
  setProject: (key: string, patch: Record<string, unknown>) =>
    request<Override>(`/api/projects/${encodeURIComponent(key)}`, patch),
  setItem: (key: string, patch: Record<string, unknown>) =>
    request<Item>(`/api/items/${encodeURIComponent(key)}`, patch),
  refresh: () => request<{ ok: boolean }>('/api/refresh', {}),
  async transcribe(audio: Blob): Promise<string> {
    const res = await fetch(boardServer() + '/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': audio.type || 'audio/webm' },
      body: audio
    })
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string }
    if (!res.ok) throw new Error(data.error || `Yazıya dökülemedi (${res.status})`)
    return data.text ?? ''
  }
}

const NOW_LIMIT = 5
const NOW_HOURS = 48
const NEXT_DAYS = 5
const WAIT_DAYS = 7

export const nowSec = (): number => Date.now() / 1000

export function ago(ts?: number): string {
  if (!ts) return ''
  const s = Math.max(0, nowSec() - ts)
  if (s < 90) return 'şimdi'
  if (s < 3600) return `${Math.round(s / 60)} dk`
  if (s < 86400) return `${Math.round(s / 3600)} sa`
  return `${Math.round(s / 86400)} g`
}

export function scopeOf(b: Board, j: Job): string {
  return b.overrides[j.key]?.scope ?? j.scope ?? 'kisisel'
}

/** Board jobs plus hand-made items, with the same shelving rules as the web board. */
/** `openKeys`: jobs with a session open in Orca right now; they sit on Now whatever its limit. */
export function shelve(b: Board, scope: string, openKeys: ReadonlySet<string> = new Set()) {
  const ov = (k: string): Override => b.overrides[k] ?? {}
  const touched = (j: Job): number =>
    Math.max(j.last_human ?? j.last_active ?? 0, ov(j.key).notes?.[0]?.at ?? 0)
  const waiting = (j: Job): boolean =>
    (j.state === 'bekliyor' || j.state === 'takildi') && nowSec() - touched(j) < WAIT_DAYS * 86400
  const manual: Job[] = b.items.map((i) => ({
    key: i.key,
    title: i.title,
    where: i.note,
    scope: i.scope ?? 'kisisel',
    area: i.area,
    manual: true,
    last_human: i.created,
    last_active: i.created
  }))
  const jobs = [...b.projects.map((j) => (ov(j.key).title ? { ...j, title: ov(j.key).title as string } : j)), ...manual].filter(
    (j) => !ov(j.key).hidden && (!scope || scopeOf(b, j) === scope)
  )
  const lanes = new Map<string, Lane>()
  const auto: Job[] = []
  for (const j of jobs) {
    const o = ov(j.key)
    const revived =
      (o.lane === 'rafta' || o.lane === 'bitti') && !j.manual && (j.last_human ?? 0) > (o.lane_at ?? 0) + 3600
    if (openKeys.has(j.key) && o.lane !== 'bitti') lanes.set(j.key, 'simdi')
    else if (o.lane && !revived) lanes.set(j.key, o.lane)
    else auto.push(j)
  }
  let room = Math.max(
    0,
    NOW_LIMIT - [...lanes.entries()].filter(([k, l]) => l === 'simdi' && !openKeys.has(k)).length
  )
  auto.sort((a, c) => touched(c) - touched(a))
  for (const j of auto) {
    const age = nowSec() - touched(j)
    if (j.state === 'bitti') lanes.set(j.key, 'bitti')
    else if (room > 0 && age < NOW_HOURS * 3600) {
      lanes.set(j.key, 'simdi')
      room--
    } else if (age < NEXT_DAYS * 86400 || waiting(j)) lanes.set(j.key, 'sirada')
    else lanes.set(j.key, 'rafta')
  }
  const pick = (lane: Lane): Job[] =>
    jobs
      .filter((j) => lanes.get(j.key) === lane)
      .sort((a, c) => Number(!!ov(c.key).pinned) - Number(!!ov(a.key).pinned) || touched(c) - touched(a))
  const next = pick('sirada')
  return {
    now: pick('simdi'),
    waiting: next.filter(waiting),
    next: next.filter((j) => !waiting(j)),
    later: pick('rafta'),
    done: pick('bitti'),
    laneOf: (j: Job): Lane => lanes.get(j.key) ?? 'rafta',
    touched,
    waitingOf: waiting
  }
}
