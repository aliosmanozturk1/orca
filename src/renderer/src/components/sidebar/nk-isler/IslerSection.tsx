// Nerede Kaldım fork: a left-sidebar "İşler" section for work that has no project.
// All data and actions go through the local.nerede-kaldim plugin's commands, so this file is the
// whole renderer side of the fork and Orca's own code only mounts it.
import React from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { SidebarSectionHeader } from '../SidebarSectionHeader'

const PLUGIN_KEY = 'local.nerede-kaldim'
const NOW_LIMIT = 5
const NOW_HOURS = 48
const NEXT_DAYS = 5
const WAIT_DAYS = 7
const MIN_HEIGHT = 96
const DEFAULT_HEIGHT = 320
const SCOPES = [
  { id: '', label: 'Hepsi' },
  { id: 'kisisel', label: 'Kişisel' },
  { id: 'is', label: 'Unicornary' }
] as const

type Session = { tool: string; machine: string; id: string; cwd: string; title: string }
type Job = {
  key: string
  title: string
  where?: string
  next?: string
  state?: string
  scope?: string
  last_human?: number
  last_active?: number
  sessions?: Session[]
  manual?: boolean
}
type Override = {
  lane?: string
  lane_at?: number
  scope?: string
  hidden?: boolean
  notes?: { at: number }[]
}
type Item = { key: string; title: string; note?: string; scope?: string; created: number }
type Live = { terminalId: string; title: string; agent: string; state: string; sessionId: string | null }
type Board = { projects: Job[]; items: Item[]; overrides: Record<string, Override>; live?: Live[] }
type Lane = 'simdi' | 'sirada' | 'rafta' | 'bitti'

function invoke<T>(commandId: string, args?: unknown): Promise<T> {
  return window.api.plugins.invokeCommand({
    pluginKey: PLUGIN_KEY,
    commandId,
    args,
    timeoutMs: 60_000
  }) as Promise<T>
}

const now = (): number => Date.now() / 1000

function ago(ts?: number): string {
  if (!ts) return ''
  const s = Math.max(0, now() - ts)
  if (s < 90) return 'şimdi'
  if (s < 3600) return `${Math.round(s / 60)} dk`
  if (s < 86400) return `${Math.round(s / 3600)} sa`
  return `${Math.round(s / 86400)} g`
}

// Same shelving rules as the board server's web page.
function shelve(board: Board, scope: string) {
  const ov = (k: string): Override => board.overrides[k] ?? {}
  const scopeOf = (j: Job): string => ov(j.key).scope ?? j.scope ?? 'kisisel'
  const touched = (j: Job): number =>
    Math.max(j.last_human ?? j.last_active ?? 0, ov(j.key).notes?.[0]?.at ?? 0)
  const waiting = (j: Job): boolean =>
    (j.state === 'bekliyor' || j.state === 'takildi') && now() - touched(j) < WAIT_DAYS * 86400
  const manual: Job[] = board.items.map((i) => ({
    key: i.key,
    title: i.title,
    where: i.note,
    scope: i.scope ?? 'kisisel',
    manual: true,
    last_human: i.created,
    last_active: i.created
  }))
  const jobs = [...board.projects, ...manual].filter(
    (j) => !ov(j.key).hidden && (!scope || scopeOf(j) === scope)
  )
  const lanes = new Map<string, Lane>()
  const auto: Job[] = []
  for (const j of jobs) {
    const o = ov(j.key)
    const revived =
      (o.lane === 'rafta' || o.lane === 'bitti') &&
      !j.manual &&
      (j.last_human ?? 0) > (o.lane_at ?? 0) + 3600
    if (o.lane && !revived) lanes.set(j.key, o.lane as Lane)
    else auto.push(j)
  }
  let room = Math.max(0, NOW_LIMIT - [...lanes.values()].filter((l) => l === 'simdi').length)
  auto.sort((a, b) => touched(b) - touched(a))
  for (const j of auto) {
    const age = now() - touched(j)
    if (j.state === 'bitti') lanes.set(j.key, 'bitti')
    else if (room > 0 && age < NOW_HOURS * 3600) {
      lanes.set(j.key, 'simdi')
      room--
    } else if (age < NEXT_DAYS * 86400 || waiting(j)) lanes.set(j.key, 'sirada')
    else lanes.set(j.key, 'rafta')
  }
  const pick = (lane: Lane): Job[] =>
    jobs.filter((j) => lanes.get(j.key) === lane).sort((a, b) => touched(b) - touched(a))
  const next = pick('sirada')
  return {
    now: pick('simdi'),
    waiting: next.filter(waiting),
    next: next.filter((j) => !waiting(j)),
    later: pick('rafta').length,
    touched,
    waitingOf: waiting
  }
}

function usePersisted(key: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = React.useState(() => localStorage.getItem(key) ?? initial)
  const set = React.useCallback(
    (v: string) => {
      localStorage.setItem(key, v)
      setValue(v)
    },
    [key]
  )
  return [value, set]
}

// The section sits under Orca's own sections; dragging its top edge up makes it taller.
function useResizableHeight() {
  const [height, setHeight] = React.useState<number>(() => {
    const saved = Number(localStorage.getItem('nk-isler-height'))
    return Number.isFinite(saved) && saved >= MIN_HEIGHT ? saved : DEFAULT_HEIGHT
  })
  const [resizing, setResizing] = React.useState(false)
  const clamp = (h: number): number =>
    Math.round(Math.min(Math.max(h, MIN_HEIGHT), window.innerHeight * 0.85))
  const save = (h: number): void => {
    const next = clamp(h)
    setHeight(next)
    localStorage.setItem('nk-isler-height', String(next))
  }
  const onMouseDown = (event: React.MouseEvent): void => {
    if (event.detail >= 2) {
      event.preventDefault()
      save(DEFAULT_HEIGHT)
      return
    }
    event.preventDefault()
    const startY = event.clientY
    const startH = height
    setResizing(true)
    const move = (e: MouseEvent): void => setHeight(clamp(startH + (startY - e.clientY)))
    const up = (e: MouseEvent): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setResizing(false)
      save(startH + (startY - e.clientY))
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      save(height + (event.key === 'ArrowUp' ? 24 : -24))
    }
  }
  return { height, resizing, onMouseDown, onKeyDown }
}

export function IslerSection(): React.JSX.Element {
  const resize = useResizableHeight()
  const [board, setBoard] = React.useState<Board | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [folded, setFolded] = usePersisted('nk-isler-folded', '0')
  const [scope, setScope] = usePersisted('nk-isler-scope', '')
  const [showNext, setShowNext] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      setBoard(await invoke<Board>('isler.state'))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  // Open sessions change by the second; the board only every few minutes.
  const [live, setLive] = React.useState<Live[]>([])
  const loadLive = React.useCallback(async () => {
    try {
      setLive(await invoke<Live[]>('isler.live'))
    } catch {
      // the board load reports plugin errors; a missed live refresh is retried in 10 s
    }
  }, [])
  React.useEffect(() => {
    if (board?.live) setLive(board.live)
  }, [board])
  React.useEffect(() => {
    const timer = window.setInterval(() => void loadLive(), 10_000)
    return () => window.clearInterval(timer)
  }, [loadLive])

  React.useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 60_000)
    const onFocus = (): void => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const liveBySession = new Map(live.filter((a) => a.sessionId).map((a) => [a.sessionId as string, a]))
  const liveOf = (job: Job): Live | undefined =>
    (job.sessions ?? []).map((x) => liveBySession.get(x.id)).find(Boolean)
  const known = new Set(
    (board?.projects ?? []).flatMap((j) => (j.sessions ?? []).map((x) => x.id))
  )
  const unplaced = live.filter((a) => !a.sessionId || !known.has(a.sessionId))

  const focus = async (terminalId: string): Promise<void> => {
    try {
      await invoke('isler.focus', { terminalId })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const open = async (job: Job): Promise<void> => {
    const running = liveOf(job)
    if (running) {
      await focus(running.terminalId)
      return
    }
    setBusyKey(job.key)
    try {
      await invoke('isler.resume', { key: job.key })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyKey(null)
    }
  }

  const newSession = async (): Promise<void> => {
    try {
      await invoke('isler.new', { agent: 'claude' })
      window.setTimeout(() => void loadLive(), 1500)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const collapsed = folded === '1'
  const shelves = board ? shelve(board, scope) : null
  const scopeLabel = SCOPES.find((s) => s.id === scope)?.label ?? 'Hepsi'
  const cycleScope = (): void => {
    const i = SCOPES.findIndex((s) => s.id === scope)
    setScope(SCOPES[(i + 1) % SCOPES.length].id)
  }

  const row = (job: Job): React.JSX.Element => {
    const running = liveOf(job)
    const live = !!running || (!job.manual && now() - (job.last_human ?? 0) < 15 * 60)
    const wait = shelves?.waitingOf(job)
    const line = wait && job.next ? job.next : job.where
    return (
      <button
        key={job.key}
        type="button"
        title={[job.title, job.where, job.next ? `Sıradaki: ${job.next}` : ''].filter(Boolean).join('\n\n')}
        onClick={() => void open(job)}
        disabled={busyKey === job.key}
        className="worktree-agent-row-hover relative flex w-full items-start gap-1.5 rounded-md py-1.5 pl-3 pr-2 text-left text-[13px] disabled:opacity-60"
      >
        <span aria-hidden className="flex h-5 shrink-0 items-center">
          <span
            className={cn(
              'size-1.5 rounded-full',
              live ? 'bg-emerald-500' : wait ? 'bg-amber-500' : 'bg-muted-foreground/50'
            )}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex h-5 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate font-medium">{job.title}</span>
            <span className="shrink-0 text-2xs text-muted-foreground">
              {busyKey === job.key ? 'açılıyor…' : running ? 'açık' : ago(shelves?.touched(job))}
            </span>
          </span>
          {line ? (
            <span className="mt-0.5 block truncate text-2xs text-muted-foreground">{line}</span>
          ) : null}
        </span>
      </button>
    )
  }

  const liveRow = (a: Live): React.JSX.Element => (
    <button
      key={a.terminalId}
      type="button"
      onClick={() => void focus(a.terminalId)}
      title={a.title}
      className="worktree-agent-row-hover relative flex w-full items-center gap-1.5 rounded-md py-1 pl-3 pr-2 text-left text-[13px]"
    >
      <span aria-hidden className="flex h-5 shrink-0 items-center">
        <span
          className={cn(
            'size-1.5 rounded-full',
            a.state === 'working'
              ? 'animate-pulse bg-emerald-500'
              : a.state === 'blocked' || a.state === 'waiting'
                ? 'bg-amber-500'
                : 'bg-emerald-500'
          )}
        />
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{a.title}</span>
      <span className="shrink-0 text-2xs text-muted-foreground">
        {a.state === 'working' ? 'çalışıyor' : a.state === 'blocked' || a.state === 'waiting' ? 'seni bekliyor' : 'açık'}
      </span>
    </button>
  )

  const group = (title: string, jobs: Job[], tone?: string): React.JSX.Element | null =>
    jobs.length ? (
      <div className="mt-1">
        <div className={cn('px-3 pb-0.5 pt-1 text-2xs font-semibold text-muted-foreground', tone)}>
          {title} <span className="font-normal">{jobs.length}</span>
        </div>
        {jobs.map(row)}
      </div>
    ) : null

  return (
    <div
      data-nk-isler=""
      className="relative flex min-h-0 shrink-0 flex-col border-t border-worktree-sidebar-section-divider"
      style={collapsed ? undefined : { height: resize.height }}
    >
      {collapsed ? null : (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-valuenow={resize.height}
          aria-label="İşler bölümünün yüksekliği"
          title="Sürükle: yükseklik · çift tık: varsayılan"
          onMouseDown={resize.onMouseDown}
          onKeyDown={resize.onKeyDown}
          className={cn(
            'absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize outline-none focus-visible:bg-ring/10',
            resize.resizing && 'bg-ring/10'
          )}
        />
      )}
      <SidebarSectionHeader
        title="İşler"
        sectionId="nk-isler"
        fold={{
          collapsed,
          label: collapsed ? 'İşleri aç' : 'İşleri kapat',
          onToggle: () => setFolded(collapsed ? '0' : '1')
        }}
        actions={
          <>
            <button
              type="button"
              onClick={cycleScope}
              title="Kişisel / Unicornary / Hepsi"
              className="rounded px-1.5 py-0.5 text-2xs font-medium text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground"
            >
              {scopeLabel}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              aria-label="İşleri yenile"
              className="rounded p-1 text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void newSession()}
              aria-label="Yeni oturum"
              title="Masaüstünde yeni Claude oturumu"
              className="rounded p-1 text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
          </>
        }
      />
      {collapsed ? null : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {error ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">
              İşler yüklenemedi: {error}
            </div>
          ) : !shelves ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">Yükleniyor…</div>
          ) : (
            <>
              {unplaced.length ? (
                <div className="mt-1">
                  <div className="px-3 pb-0.5 pt-1 text-2xs font-semibold text-muted-foreground">
                    Açık <span className="font-normal">{unplaced.length}</span>
                  </div>
                  {unplaced.map(liveRow)}
                </div>
              ) : null}
              {group('Şimdi', shelves.now)}
              {group('Senden bekliyor', shelves.waiting, 'text-amber-600 dark:text-amber-400')}
              {shelves.next.length ? (
                <div className="mt-1">
                  <button
                    type="button"
                    onClick={() => setShowNext(!showNext)}
                    className="px-3 pb-0.5 pt-1 text-2xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Sırada <span className="font-normal">{shelves.next.length}</span>{' '}
                    {showNext ? '▾' : '▸'}
                  </button>
                  {showNext ? shelves.next.map(row) : null}
                </div>
              ) : null}
              {shelves.later ? (
                <div className="px-3 pt-1 text-2xs text-muted-foreground">
                  Rafta {shelves.later} iş (tam pano: Nerede kaldım paneli)
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  )
}
