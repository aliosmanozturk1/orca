// Nerede Kaldım fork: the left-sidebar "İşler" section. Work without a project (desktop-root agent
// sessions and jobs from the Nerede Kaldım board) on shelves, plus quick idea and brain-dump capture.
// Orca's own code only mounts this; everything else lives in this folder.
import React from 'react'
import { ChevronRight, Mic, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { SidebarSectionHeader } from '../SidebarSectionHeader'
import {
  ago,
  board,
  nowSec,
  scopeOf,
  shelve,
  type Board,
  type Job,
  type Lane,
  type PlanItem
} from './nk-board'
import { focusTerminal, liveAgents, newSession, resumeSession, type LiveAgent } from './nk-orca'

const MIN_HEIGHT = 120
const DEFAULT_HEIGHT = 420
const SCOPES = [
  { id: '', label: 'Hepsi' },
  { id: 'kisisel', label: 'Kişisel' },
  { id: 'is', label: 'Unicornary' }
] as const
const LANES: { id: Lane; label: string }[] = [
  { id: 'simdi', label: 'Şimdi' },
  { id: 'sirada', label: 'Sırada' },
  { id: 'rafta', label: 'Rafta' },
  { id: 'bitti', label: 'Bitti' }
]
const iconButton =
  'rounded p-1 text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground disabled:opacity-50'
const smallButton =
  'rounded border border-border px-2 py-0.5 text-2xs font-medium hover:bg-worktree-sidebar-accent disabled:opacity-50'

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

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

// Records with Orca's window microphone and hands the audio to the board's Whisper.
function useRecorder(onText: (text: string) => void) {
  const [state, setState] = React.useState<'idle' | 'recording' | 'busy'>('idle')
  const [seconds, setSeconds] = React.useState(0)
  const recorder = React.useRef<MediaRecorder | null>(null)
  const toggle = async (): Promise<void> => {
    if (state === 'busy') return
    if (recorder.current?.state === 'recording') {
      recorder.current.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      )
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const chunks: Blob[] = []
      const started = Date.now()
      const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500)
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onstop = async () => {
        window.clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
        recorder.current = null
        setState('busy')
        try {
          const text = await board.transcribe(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }))
          if (text) onText(text)
          else toast.message('Kayıtta konuşma duyulmadı')
        } catch (e) {
          toast.error(message(e))
        } finally {
          setState('idle')
        }
      }
      recorder.current = rec
      rec.start()
      setSeconds(0)
      setState('recording')
    } catch (e) {
      toast.error(`Mikrofon açılamadı: ${message(e)}`)
    }
  }
  return { state, seconds, toggle }
}

export function IslerSection(): React.JSX.Element {
  const [data, setData] = React.useState<Board | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [live, setLive] = React.useState<LiveAgent[]>([])
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [openKey, setOpenKey] = React.useState<string | null>(null)
  const [folded, setFolded] = usePersisted('nk-isler-folded', '0')
  const [scope, setScope] = usePersisted('nk-isler-scope', '')
  const [shown, setShown] = React.useState<Record<string, boolean>>({})
  const [text, setText] = React.useState('')
  const [plan, setPlan] = React.useState<(PlanItem & { keep: boolean })[] | null>(null)
  const [planning, setPlanning] = React.useState(false)
  const resize = useResizableHeight()
  const recorder = useRecorder((t) => setText((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t)))

  const load = React.useCallback(async () => {
    try {
      setData(await board.state())
      setError(null)
    } catch (e) {
      setError(message(e))
    }
  }, [])
  const loadLive = React.useCallback(async () => {
    try {
      setLive(await liveAgents())
    } catch {
      setLive([])
    }
  }, [])

  React.useEffect(() => {
    void load()
    void loadLive()
    const slow = window.setInterval(() => void load(), 60_000)
    const fast = window.setInterval(() => void loadLive(), 8_000)
    const onFocus = (): void => {
      void load()
      void loadLive()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(slow)
      window.clearInterval(fast)
      window.removeEventListener('focus', onFocus)
    }
  }, [load, loadLive])

  const run = async (key: string, work: () => Promise<void>): Promise<void> => {
    setBusyKey(key)
    try {
      await work()
    } catch (e) {
      toast.error(message(e))
    } finally {
      setBusyKey(null)
    }
  }

  const openJob = (job: Job): Promise<void> =>
    run(job.key, async () => {
      const session = (job.sessions ?? []).find((s) => s.tool === 'claude' || s.tool === 'codex')
      if (session) await resumeSession(session)
      else await newSession()
      window.setTimeout(() => void loadLive(), 2000)
    })

  const startNew = (): Promise<void> =>
    run('__new', async () => {
      await newSession()
      window.setTimeout(() => void loadLive(), 2000)
    })

  const setLane = async (job: Job, lane: Lane): Promise<void> => {
    try {
      const o = await board.setProject(job.key, { lane })
      setData((d) => (d ? { ...d, overrides: { ...d.overrides, [job.key]: o } } : d))
    } catch (e) {
      toast.error(message(e))
    }
  }

  const flipScope = async (job: Job): Promise<void> => {
    if (!data) return
    const next = scopeOf(data, job) === 'is' ? 'kisisel' : 'is'
    try {
      if (job.manual) {
        const item = await board.setItem(job.key, { scope: next })
        setData((d) => (d ? { ...d, items: d.items.map((i) => (i.key === job.key ? item : i)) } : d))
      } else {
        const o = await board.setProject(job.key, { scope: next })
        setData((d) => (d ? { ...d, overrides: { ...d.overrides, [job.key]: o } } : d))
      }
      toast.message(next === 'is' ? 'Unicornary grubuna taşındı' : 'Kişisel gruba taşındı')
    } catch (e) {
      toast.error(message(e))
    }
  }

  const saveIdea = async (): Promise<void> => {
    const t = text.trim()
    if (!t) return
    try {
      await board.addIdea(t, 'orca')
      setText('')
      toast.message('Fikirlere eklendi')
      void load()
    } catch (e) {
      toast.error(message(e))
    }
  }

  const splitDump = async (): Promise<void> => {
    const t = text.trim()
    if (!t) return
    setPlanning(true)
    try {
      const { items } = await board.plan(t)
      setPlan(items.map((i) => ({ ...i, keep: true })))
    } catch (e) {
      toast.error(message(e))
    } finally {
      setPlanning(false)
    }
  }

  const applyPlan = async (): Promise<void> => {
    if (!plan) return
    try {
      const chosen: PlanItem[] = plan
        .filter((p) => p.keep)
        .map((p) => ({ match: p.match, title: p.title, note: p.note, area: p.area, scope: p.scope, lane: p.lane }))
      const res = await board.apply(chosen)
      setPlan(null)
      setText('')
      toast.message(`${res.created} yeni iş, ${res.updated} işe not eklendi`)
      void load()
    } catch (e) {
      toast.error(message(e))
    }
  }

  const collapsed = folded === '1'
  const shelves = data ? shelve(data, scope) : null
  const scopeLabel = SCOPES.find((s) => s.id === scope)?.label ?? 'Hepsi'
  const cycleScope = (): void => {
    const i = SCOPES.findIndex((s) => s.id === scope)
    setScope(SCOPES[(i + 1) % SCOPES.length].id)
  }
  const titleOf = (key: string): string =>
    data?.projects.find((p) => p.key === key)?.title ??
    data?.items.find((i) => i.key === key)?.title ??
    key
  const openIdeas = data ? data.ideas.filter((i) => !i.done) : []

  const detail = (job: Job): React.JSX.Element => {
    const notes = data?.overrides[job.key]?.notes ?? []
    const lane = shelves?.laneOf(job)
    return (
      <div className="mx-2 mb-1.5 rounded-md border border-border px-2.5 py-2 text-2xs leading-4">
        {job.where ? <p className="m-0 text-xs leading-5">{job.where}</p> : null}
        {job.next ? (
          <p className="m-0 mt-1.5 rounded bg-worktree-sidebar-accent px-2 py-1 text-xs leading-5">
            <span className="font-semibold">Sıradaki:</span> {job.next}
          </p>
        ) : null}
        {notes.length ? (
          <div className="mt-1.5 text-muted-foreground">
            {notes.slice(0, 3).map((n) => (
              <div key={n.at}>• {n.text}</div>
            ))}
          </div>
        ) : null}
        {(job.done ?? []).length ? (
          <ul className="m-0 mt-1.5 list-disc pl-4 text-muted-foreground">
            {(job.done ?? []).slice(-5).map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        ) : null}
        {(job.sessions ?? []).slice(0, 5).map((s) => (
          <div key={s.id} className="mt-1 flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate">
              {s.title || 'Başlıksız oturum'}
              <span className="text-muted-foreground">
                {' '}
                · {s.tool} · {s.machine} · {ago(s.last_active)}
              </span>
            </span>
            {s.tool === 'claude' || s.tool === 'codex' ? (
              <button
                type="button"
                className={smallButton}
                disabled={busyKey === s.id}
                onClick={() => void run(s.id, () => resumeSession(s))}
              >
                Devam et
              </button>
            ) : null}
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-1">
          {LANES.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => void setLane(job, l.id)}
              className={cn(smallButton, lane === l.id && 'border-foreground/40 bg-worktree-sidebar-accent')}
            >
              {l.label}
            </button>
          ))}
          <button type="button" className={smallButton} onClick={() => void flipScope(job)}>
            {data && scopeOf(data, job) === 'is' ? '→ Kişisel' : '→ Unicornary'}
          </button>
        </div>
      </div>
    )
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
            onClick={() => void openJob(job)}
            disabled={busyKey === job.key}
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
                  {busyKey === job.key ? 'açılıyor…' : ago(shelves?.touched(job))}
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
        {isOpen ? detail(job) : null}
      </div>
    )
  }

  const liveRow = (a: LiveAgent): React.JSX.Element => {
    const waiting = a.state === 'blocked' || a.state === 'waiting'
    return (
      <button
        key={a.terminalId}
        type="button"
        onClick={() => void focusTerminal(a.terminalId).catch((e) => toast.error(message(e)))}
        title={a.title}
        className="worktree-agent-row-hover relative flex w-full items-center gap-1.5 rounded-md py-1 pl-3 pr-2 text-left text-[13px]"
      >
        <span aria-hidden className="flex h-5 shrink-0 items-center">
          <span
            className={cn(
              'size-1.5 rounded-full',
              a.state === 'working' ? 'animate-pulse bg-emerald-500' : waiting ? 'bg-amber-500' : 'bg-emerald-500'
            )}
          />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{a.title}</span>
        <span className="shrink-0 text-2xs text-muted-foreground">
          {a.state === 'working' ? 'çalışıyor' : waiting ? 'seni bekliyor' : 'açık'}
        </span>
      </button>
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
                void load()
                void loadLive()
                void board.refresh().catch(() => undefined)
              }}
            >
              <RefreshCw className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Yeni Claude oturumu"
              title="Masaüstünde yeni Claude oturumu"
              className={iconButton}
              disabled={busyKey === '__new'}
              onClick={() => void startNew()}
            >
              <Plus className="size-3.5" />
            </button>
          </>
        }
      />
      {collapsed ? null : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          <div className="mx-2 mb-1 rounded-md border border-border px-2 py-1.5 focus-within:border-foreground/30">
            <textarea
              value={text}
              rows={1}
              onChange={(e) => {
                setText(e.target.value)
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(140, e.target.scrollHeight)}px`
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void saveIdea()
                }
              }}
              placeholder="Aklına geleni yaz ya da konuş…"
              aria-label="Fikir ya da kafandakiler"
              className="w-full resize-none border-0 bg-transparent text-xs leading-5 outline-none placeholder:text-muted-foreground"
            />
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Sesli not"
                title="Bas, konuş, tekrar bas"
                disabled={recorder.state === 'busy'}
                onClick={() => void recorder.toggle()}
                className={cn(
                  iconButton,
                  recorder.state === 'recording' && 'bg-red-500 text-white hover:bg-red-500 hover:text-white'
                )}
              >
                <Mic className="size-3.5" />
              </button>
              <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                {recorder.state === 'recording'
                  ? `Kaydediyor ${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}`
                  : recorder.state === 'busy'
                    ? 'Yazıya dökülüyor…'
                    : ''}
              </span>
              <button type="button" className={smallButton} disabled={!text.trim()} onClick={() => void saveIdea()}>
                Fikir
              </button>
              <button
                type="button"
                className={smallButton}
                disabled={!text.trim() || planning}
                onClick={() => void splitDump()}
                title="Metni işlere böler, eklemeden önce gösterir"
              >
                {planning ? 'Bölünüyor…' : 'İşlere böl'}
              </button>
            </div>
            {plan ? (
              <div className="mt-1.5 border-t border-border pt-1.5 text-2xs">
                {plan.map((p, i) => (
                  <label key={`${p.title}-${i}`} className="flex items-start gap-1.5 py-0.5">
                    <input
                      type="checkbox"
                      checked={p.keep}
                      onChange={() =>
                        setPlan((cur) => cur && cur.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)))
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="text-muted-foreground">
                        {p.match ? `${titleOf(p.match)} işine not` : 'Yeni iş'},{' '}
                        {LANES.find((l) => l.id === p.lane)?.label}
                      </span>
                      <span className="block text-xs">{p.match ? p.note : p.title}</span>
                    </span>
                  </label>
                ))}
                <div className="mt-1 flex gap-1.5">
                  <button type="button" className={smallButton} onClick={() => void applyPlan()}>
                    Panoya ekle
                  </button>
                  <button type="button" className={smallButton} onClick={() => setPlan(null)}>
                    Vazgeç
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {live.length ? (
            <div className="mt-0.5">
              {heading('Açık', live.length)}
              {live.map(liveRow)}
            </div>
          ) : null}
          {error ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">İşler yüklenemedi: {error}</div>
          ) : !shelves ? (
            <div className="px-3 py-1.5 text-2xs text-muted-foreground">Yükleniyor…</div>
          ) : (
            <>
              {group('Şimdi', shelves.now)}
              {group('Senden bekliyor', shelves.waiting, { tone: 'text-amber-600 dark:text-amber-400' })}
              {group('Sırada', shelves.next, { toggleId: 'sirada' })}
              {group('Rafta', shelves.later, { toggleId: 'rafta' })}
              {group('Bitti', shelves.done, { toggleId: 'bitti' })}
              {openIdeas.length ? (
                <div className="mt-0.5">
                  {heading('Fikirler', openIdeas.length, undefined, 'fikir')}
                  {shown.fikir
                    ? openIdeas.map((i) => (
                        <div key={i.id} className="group/idea flex items-start gap-1.5 py-1 pl-3 pr-2 text-xs">
                          <span className="min-w-0 flex-1 whitespace-pre-wrap">{i.text}</span>
                          <button
                            type="button"
                            className={cn(smallButton, 'opacity-0 group-hover/idea:opacity-100')}
                            onClick={() =>
                              void board
                                .closeIdea(i.id)
                                .then(load)
                                .catch((e) => toast.error(message(e)))
                            }
                          >
                            Tamam
                          </button>
                        </div>
                      ))
                    : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  )
}
