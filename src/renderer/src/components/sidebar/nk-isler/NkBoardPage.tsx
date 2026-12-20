// Nerede Kaldım fork: the full board, opened from its app-rail button over the main area.
import React from 'react'
import { createPortal } from 'react-dom'
import { Plus, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { ago, board, nowSec, type Job } from './nk-board'
import { focusTerminal, newSession, type LiveAgent } from './nk-orca'
import { Capture, JobDetail, SCOPES, iconButton, message, smallButton, useBoard } from './nk-ui'

// ---- open state shared by the rail button and the page
let boardOpen = false
const listeners = new Set<() => void>()
export function setNkBoardOpen(open: boolean): void {
  boardOpen = open
  listeners.forEach((l) => l())
}
export function useNkBoardOpen(): boolean {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => boardOpen
  )
}

function Card({
  job,
  api,
  selected,
  onSelect
}: {
  job: Job
  api: ReturnType<typeof useBoard>
  selected: boolean
  onSelect: () => void
}): React.JSX.Element {
  const wait = api.shelves?.waitingOf(job)
  const fresh = !job.manual && nowSec() - (job.last_human ?? 0) < 15 * 60
  const line = wait && job.next ? job.next : job.where
  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={() => void api.openJob(job)}
      title="Tıkla: detay · çift tıkla: oturuma devam"
      className={cn(
        'w-full rounded-lg border border-border bg-background px-3 py-2 text-left hover:border-foreground/30',
        selected && 'border-foreground/40 bg-worktree-sidebar-accent'
      )}
    >
      <span className="flex items-center gap-2">
        <span
          className={cn(
            'size-1.5 shrink-0 rounded-full',
            fresh ? 'bg-emerald-500' : wait ? 'bg-amber-500' : 'bg-muted-foreground/50'
          )}
        />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{job.title}</span>
        <span className="shrink-0 text-2xs text-muted-foreground">{ago(api.shelves?.touched(job))}</span>
      </span>
      {line ? <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">{line}</span> : null}
      {wait ? <span className="mt-1 block text-2xs font-semibold text-amber-600 dark:text-amber-400">Senden bekliyor</span> : null}
    </button>
  )
}

function Column({
  title,
  jobs,
  api,
  selectedKey,
  onSelect,
  compact
}: {
  title: string
  jobs: Job[]
  api: ReturnType<typeof useBoard>
  selectedKey: string | null
  onSelect: (key: string) => void
  compact?: boolean
}): React.JSX.Element {
  const [all, setAll] = React.useState(false)
  const limit = compact ? 12 : 40
  const shown = all ? jobs : jobs.slice(0, limit)
  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <h2 className="m-0 mb-2 flex items-baseline gap-2 text-sm font-semibold">
        {title} <span className="text-xs font-normal text-muted-foreground">{jobs.length}</span>
      </h2>
      <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto pb-6 pr-1">
        {shown.length ? (
          shown.map((j) => (
            <Card key={j.key} job={j} api={api} selected={selectedKey === j.key} onSelect={() => onSelect(j.key)} />
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            Boş
          </div>
        )}
        {jobs.length > shown.length ? (
          <button type="button" className="py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setAll(true)}>
            + {jobs.length - shown.length} iş daha
          </button>
        ) : null}
      </div>
    </section>
  )
}

function LiveStrip({ live }: { live: LiveAgent[] }): React.JSX.Element | null {
  if (!live.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">Açık</span>
      {live.map((a) => (
        <button
          key={a.terminalId}
          type="button"
          onClick={() => {
            setNkBoardOpen(false)
            void focusTerminal(a.terminalId).catch((e) => toast.error(message(e)))
          }}
          className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs hover:bg-worktree-sidebar-accent"
        >
          <span className={cn('size-1.5 rounded-full', a.state === 'working' ? 'animate-pulse bg-emerald-500' : a.state === 'blocked' || a.state === 'waiting' ? 'bg-amber-500' : 'bg-emerald-500')} />
          {a.title}
        </button>
      ))}
    </div>
  )
}

function BoardPage({ left }: { left: number }): React.JSX.Element {
  const api = useBoard()
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null)
  const ideas = api.data ? api.data.ideas.filter((i) => !i.done) : []
  const s = api.shelves
  const all = s ? [...s.now, ...s.waiting, ...s.next, ...s.later, ...s.done] : []
  const selected = all.find((j) => j.key === selectedKey) ?? null

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (selectedKey) setSelectedKey(null)
        else setNkBoardOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedKey])

  return (
    <div
      role="dialog"
      aria-label="Nerede kaldım"
      className="fixed inset-y-0 right-0 z-40 flex bg-background text-foreground"
      style={{ left }}
    >
      <div className="flex min-w-0 flex-1 flex-col px-6 pt-5">
        <header className="flex items-center gap-3">
          <h1 className="m-0 text-lg font-semibold">Nerede kaldım</h1>
          <div className="flex rounded-md border border-border p-0.5">
            {SCOPES.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => api.setScope(sc.id)}
                className={cn('rounded px-2.5 py-0.5 text-xs font-medium text-muted-foreground', api.scope === sc.id && 'bg-worktree-sidebar-accent text-foreground')}
              >
                {sc.label}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          <button
            type="button"
            className={smallButton}
            onClick={() => {
              setNkBoardOpen(false)
              void newSession().catch((e) => toast.error(message(e)))
            }}
          >
            <Plus className="mr-1 inline size-3" />
            Yeni Claude
          </button>
          <button
            type="button"
            aria-label="Yenile"
            className={iconButton}
            onClick={() => {
              void api.load()
              void api.loadLive()
              void board.refresh().catch(() => undefined)
            }}
          >
            <RefreshCw className="size-4" />
          </button>
          <button type="button" aria-label="Kapat" className={iconButton} onClick={() => setNkBoardOpen(false)}>
            <X className="size-4" />
          </button>
        </header>
        <div className="mt-4 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
          <Capture api={api} />
          <div className="min-h-0 overflow-y-auto rounded-lg border border-border px-3 py-2 text-xs" style={{ maxHeight: 132 }}>
            <div className="mb-1 font-semibold text-muted-foreground">Fikirler {ideas.length}</div>
            {ideas.length ? (
              ideas.map((i) => (
                <div key={i.id} className="group/idea flex items-start gap-2 py-0.5">
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">{i.text}</span>
                  <button
                    type="button"
                    className={cn(smallButton, 'opacity-0 group-hover/idea:opacity-100')}
                    onClick={() => void board.closeIdea(i.id).then(api.load).catch((e) => toast.error(message(e)))}
                  >
                    Tamam
                  </button>
                </div>
              ))
            ) : (
              <div className="text-muted-foreground">Henüz fikir yok.</div>
            )}
          </div>
        </div>
        <div className="mt-3">
          <LiveStrip live={api.live} />
        </div>
        {api.error ? (
          <div className="mt-6 text-sm text-muted-foreground">Pano yüklenemedi: {api.error}</div>
        ) : !s ? (
          <div className="mt-6 text-sm text-muted-foreground">Yükleniyor…</div>
        ) : (
          <div className="mt-4 grid min-h-0 flex-1 grid-cols-4 gap-4">
            <Column title="Şimdi" jobs={s.now} api={api} selectedKey={selectedKey} onSelect={setSelectedKey} />
            <Column title="Senden bekliyor · Sırada" jobs={[...s.waiting, ...s.next]} api={api} selectedKey={selectedKey} onSelect={setSelectedKey} />
            <Column title="Rafta" jobs={s.later} api={api} selectedKey={selectedKey} onSelect={setSelectedKey} compact />
            <Column title="Bitti" jobs={s.done} api={api} selectedKey={selectedKey} onSelect={setSelectedKey} compact />
          </div>
        )}
      </div>
      {selected ? (
        <aside className="flex w-[380px] shrink-0 flex-col border-l border-border px-5 pt-5">
          <div className="flex items-start gap-2">
            <h2 className="m-0 min-w-0 flex-1 text-base font-semibold">{selected.title}</h2>
            <button type="button" aria-label="Detayı kapat" className={iconButton} onClick={() => setSelectedKey(null)}>
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-1 text-2xs text-muted-foreground">
            {selected.area ? `${selected.area} · ` : ''}
            son hareket {ago(api.shelves?.touched(selected))}
          </div>
          <button
            type="button"
            className="mt-3 rounded-md bg-foreground px-3 py-1.5 text-xs font-semibold text-background disabled:opacity-60"
            disabled={api.busyKey === selected.key}
            onClick={() => {
              setNkBoardOpen(false)
              void api.openJob(selected)
            }}
          >
            {api.busyKey === selected.key ? 'Açılıyor…' : 'Son oturuma devam et'}
          </button>
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pb-6">
            <JobDetail api={api} job={selected} />
          </div>
        </aside>
      ) : null}
    </div>
  )
}

/** Mounted by the rail button; draws the board over everything right of the rail while open. */
export function NkBoardPortal({ anchor }: { anchor: React.RefObject<HTMLElement | null> }): React.JSX.Element | null {
  const open = useNkBoardOpen()
  const [left, setLeft] = React.useState(48)
  React.useLayoutEffect(() => {
    if (!open) return
    const measure = (): void => {
      const rail = anchor.current?.closest('[role="toolbar"]')?.parentElement ?? anchor.current
      if (rail) setLeft(Math.round(rail.getBoundingClientRect().right))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open, anchor])
  return open ? createPortal(<BoardPage left={left} />, document.body) : null
}
