// Nerede Kaldım fork: the left-sidebar "İşler" section. Work without a project (desktop-root agent
// sessions and jobs from the Nerede Kaldım board) on shelves; the full board opens from the app rail.
// Orca's own code only mounts this; everything else lives in this folder.
import React from 'react'
import { ChevronRight, MoreHorizontal, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { SidebarSectionHeader } from '../SidebarSectionHeader'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ago, board, nowSec, type Job } from './nk-board'
import {
  bareTitle,
  focusTerminal,
  folderName,
  moveSession,
  newSession,
  type LiveAgent,
  type MoveMode,
  SESSION_AGENTS
} from './nk-orca'
import { JobDetail, SCOPES, iconButton, message, smallButton, useBoard, usePersisted } from './nk-ui'

const MOVE_OPTIONS: { mode: MoveMode; label: string; hint: string }[] = [
  { mode: 'mini-project', label: "Mac mini'de projeye çevir", hint: "Mini'de çalışır, Air'deki Orca'dan devam edersin" },
  { mode: 'project', label: "Bu Mac'te projeye çevir", hint: 'Kalıcı proje olur, Projeler listesine girer' },
  { mode: 'mini', label: "Mac mini'de devam et", hint: 'Proje açmadan, mini’de ~/Desktop’ta sürer' }
]

const MIN_HEIGHT = 120
const DEFAULT_HEIGHT = 380

// The section sits under Orca's own sections; dragging its top edge up makes it taller.
function useResizableHeight() {
  const [height, setHeight] = React.useState<number>(() => {
    const saved = Number(localStorage.getItem('nk-isler-height'))
    return Number.isFinite(saved) && saved >= MIN_HEIGHT ? saved : DEFAULT_HEIGHT
  })
  const [resizing, setResizing] = React.useState(false)
  const clamp = (h: number): number =>
    Math.round(Math.min(Math.max(h, MIN_HEIGHT), window.innerHeight * 0.88))
  const save = (h: number): void => {
    const next = clamp(h)
    setHeight(next)
    localStorage.setItem('nk-isler-height', String(next))
  }
  const onMouseDown = (event: React.MouseEvent): void => {
    event.preventDefault()
    if (event.detail >= 2) {
      save(DEFAULT_HEIGHT)
      return
    }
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
  const api = useBoard()
  const [openKey, setOpenKey] = React.useState<string | null>(null)
  const [moveFor, setMoveFor] = React.useState<string | null>(null)
  const [moveMode, setMoveMode] = React.useState<MoveMode>('mini-project')
  const [moveName, setMoveName] = React.useState('')
  const startMove = async (a: LiveAgent): Promise<void> => {
    setMoveFor(null)
    try {
      await moveSession(a, moveMode, moveName.trim())
      window.setTimeout(() => void api.loadLive(), 8000)
    } catch (e) {
      toast.error(message(e))
    }
  }
  const [folded, setFolded] = usePersisted('nk-isler-folded', '0')
  const [shown, setShown] = React.useState<Record<string, boolean>>({})
  const resize = useResizableHeight()
  const collapsed = folded === '1'
  const shelves = api.shelves
  const scopeLabel = SCOPES.find((s) => s.id === api.scope)?.label ?? 'Hepsi'
  const cycleScope = (): void => {
    const i = SCOPES.findIndex((s) => s.id === api.scope)
    api.setScope(SCOPES[(i + 1) % SCOPES.length].id)
  }

  const row = (job: Job): React.JSX.Element => {
    const wait = shelves?.waitingOf(job)
    const fresh = !job.manual && nowSec() - (job.last_human ?? 0) < 15 * 60
    const line = wait && job.next ? job.next : job.where
    const isOpen = openKey === job.key
    return (
      <div key={job.key}>
        <div className="group/nk relative flex items-start">
          <button
            type="button"
            title={line || job.title}
            onClick={() => void api.openJob(job)}
            disabled={api.busyKey === job.key}
            className="worktree-agent-row-hover relative flex min-w-0 flex-1 items-start gap-1.5 rounded-md py-1.5 pl-3 pr-6 text-left text-[13px] disabled:opacity-60"
          >
            <span aria-hidden className="flex h-5 shrink-0 items-center">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  fresh ? 'bg-emerald-500' : wait ? 'bg-amber-500' : 'bg-muted-foreground/50'
                )}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex h-5 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-medium">{job.title}</span>
                <span className="shrink-0 text-2xs text-muted-foreground">
                  {api.busyKey === job.key ? 'açılıyor…' : ago(shelves?.touched(job))}
                </span>
              </span>
              {line ? (
                <span className="mt-0.5 block truncate text-2xs text-muted-foreground">{line}</span>
              ) : null}
            </span>
          </button>
          <button
            type="button"
            aria-label={isOpen ? 'Detayı kapat' : 'Detayı aç'}
            onClick={() => setOpenKey(isOpen ? null : job.key)}
            className={cn(
              iconButton,
              'absolute right-1 top-1.5 opacity-0 group-hover/nk:opacity-100 focus-visible:opacity-100',
              isOpen && 'opacity-100'
            )}
          >
            <ChevronRight className={cn('size-3.5 transition-transform', isOpen && 'rotate-90')} />
          </button>
        </div>
        {isOpen ? (
          <div className="mx-2 mb-1.5 rounded-md border border-border px-2.5 py-2">
            <JobDetail api={api} job={job} />
          </div>
        ) : null}
      </div>
    )
  }

  // An open session carries the agent's own name ("… | Desktop"); show the job it belongs to instead.
  const jobBySessionTitle = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const job of api.data?.projects ?? []) {
      const name = api.data?.overrides[job.key]?.title || job.title
      for (const s of job.sessions ?? []) if (s.title && !map.has(s.title)) map.set(s.title, name)
    }
    return map
  }, [api.data])
  /** The job's name, and the agent's own name below it when they differ (the tab shows the latter). */
  const liveTitle = (a: LiveAgent): { job: string | null; agent: string } => {
    const bare = bareTitle(a.title)
    return { job: jobBySessionTitle.get(bare) ?? jobBySessionTitle.get(a.title) ?? null, agent: bare }
  }

  const liveRow = (a: LiveAgent): React.JSX.Element => {
    const waiting = a.state === 'blocked' || a.state === 'waiting'
    const movable = a.agent === 'codex' || a.agent === 'claude'
    const isOpen = moveFor === a.terminalId
    return (
      <div key={a.terminalId}>
        <div className="group/live relative flex items-center">
          <button
            type="button"
            onClick={() => void focusTerminal(a.terminalId).catch((e) => toast.error(message(e)))}
            title={a.title}
            className="worktree-agent-row-hover relative flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 pl-3 pr-7 text-left text-[13px]"
          >
            <span aria-hidden className="flex h-5 shrink-0 items-center">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  a.state === 'working' ? 'animate-pulse bg-emerald-500' : waiting ? 'bg-amber-500' : 'bg-emerald-500'
                )}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{liveTitle(a).job ?? liveTitle(a).agent}</span>
              {liveTitle(a).job && liveTitle(a).job !== liveTitle(a).agent ? (
                <span className="block truncate text-2xs text-muted-foreground">{liveTitle(a).agent}</span>
              ) : null}
            </span>
            <span className="shrink-0 text-2xs text-muted-foreground group-hover/live:invisible">
              {a.state === 'working' ? 'çalışıyor' : waiting ? 'seni bekliyor' : 'açık'}
            </span>
          </button>
          {movable ? (
            <button
              type="button"
              aria-label="Oturumu taşı"
              title="Projeye çevir ya da Mac mini'ye taşı"
              onClick={() => {
                setMoveFor(isOpen ? null : a.terminalId)
                setMoveName(folderName(a.title))
                setMoveMode('mini-project')
              }}
              className={cn(
                iconButton,
                'absolute right-1 opacity-0 group-hover/live:opacity-100 focus-visible:opacity-100',
                isOpen && 'opacity-100'
              )}
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          ) : null}
        </div>
        {isOpen ? (
          <div className="mx-2 mb-1.5 rounded-md border border-border px-2.5 py-2 text-2xs">
            {MOVE_OPTIONS.map((o) => (
              <label key={o.mode} className="flex cursor-pointer items-start gap-1.5 py-0.5">
                <input
                  type="radio"
                  name={`move-${a.terminalId}`}
                  checked={moveMode === o.mode}
                  onChange={() => setMoveMode(o.mode)}
                  className="mt-0.5"
                />
                <span>
                  <span className="text-xs font-medium">{o.label}</span>
                  <span className="block text-muted-foreground">{o.hint}</span>
                </span>
              </label>
            ))}
            {moveMode !== 'mini' ? (
              <label className="mt-1.5 block">
                <span className="text-muted-foreground">Proje klasörü: Projects/Personal/</span>
                <input
                  value={moveName}
                  onChange={(e) => setMoveName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void startMove(a)
                  }}
                  className="mt-0.5 w-full rounded border border-border bg-transparent px-1.5 py-0.5 text-xs outline-none focus:border-foreground/40"
                  aria-label="Proje klasörünün adı"
                />
              </label>
            ) : null}
            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                className={smallButton}
                disabled={moveMode !== 'mini' && !moveName.trim()}
                onClick={() => void startMove(a)}
              >
                Taşı
              </button>
              <button type="button" className={smallButton} onClick={() => setMoveFor(null)}>
                Vazgeç
              </button>
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  const heading = (label: string, count: number, tone?: string, toggleId?: string): React.JSX.Element => (
    <button
      type="button"
      disabled={!toggleId}
      onClick={() => toggleId && setShown((s) => ({ ...s, [toggleId]: !s[toggleId] }))}
      className={cn(
        'flex w-full items-center gap-1 px-3 pb-0.5 pt-1.5 text-left text-2xs font-semibold text-muted-foreground enabled:hover:text-foreground',
        tone
      )}
    >
      {label} <span className="font-normal">{count}</span>
      {toggleId ? (
        <ChevronRight className={cn('size-3 transition-transform', shown[toggleId] && 'rotate-90')} />
      ) : null}
    </button>
  )

  const group = (
    label: string,
    jobs: Job[],
    opts: { tone?: string; toggleId?: string } = {}
  ): React.JSX.Element | null =>
    jobs.length ? (
      <div className="mt-0.5">
        {heading(label, jobs.length, opts.tone, opts.toggleId)}
        {!opts.toggleId || shown[opts.toggleId] ? jobs.map(row) : null}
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
              aria-label="İşleri yenile"
              title="Yenile"
              className={iconButton}
              onClick={() => {
                void api.load()
                void api.loadLive()
                void board.refresh().catch(() => undefined)
              }}
            >
              <RefreshCw className="size-3.5" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Yeni Claude oturumu"
                  title="Yeni Claude oturumu: bu Mac'te ya da Mac mini'de"
                  className={iconButton}
                  disabled={api.busyKey === '__new'}
                >
                  <Plus className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(
                  [
                    ['air', "Bu Mac'te"],
                    ['mini', "Mac mini'de"]
                  ] as const
                ).map(([machine, label]) => (
                  <DropdownMenuSub key={machine}>
                    <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {SESSION_AGENTS.map((agent) => (
                        <DropdownMenuItem
                          key={agent.id}
                          onSelect={() => void api.run('__new', () => newSession(machine, agent.id))}
                        >
                          {agent.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {collapsed ? null : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {api.live.length ? (
            <div className="mt-0.5">
              {heading('Açık', api.live.length)}
              {api.live.map(liveRow)}
            </div>
          ) : null}
          {api.error ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">İşler yüklenemedi: {api.error}</div>
          ) : !shelves ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">Yükleniyor…</div>
          ) : (
            <>
              {group('Şimdi', shelves.now)}
              {group('Senden bekliyor', shelves.waiting, { tone: 'text-amber-600 dark:text-amber-400' })}
              {group('Sırada', shelves.next, { toggleId: 'sirada' })}
              {group('Rafta', shelves.later, { toggleId: 'rafta' })}
            </>
          )}
        </div>
      )}
    </div>
  )
}
