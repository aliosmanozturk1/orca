// Nerede Kaldım fork: state and pieces shared by the sidebar section and the full board page.
import React from 'react'
import { Mic } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { ago, board, scopeOf, shelve, type Board, type Job, type Lane, type PlanItem } from './nk-board'
import { bareTitle, liveAgents, newSession, openAgentNames, resumeSession, type LiveAgent } from './nk-orca'

export const iconButton =
  'rounded p-1 text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground disabled:opacity-50'
export const smallButton =
  'rounded border border-border px-2 py-0.5 text-2xs font-medium hover:bg-worktree-sidebar-accent disabled:opacity-50'
export const LANES: { id: Lane; label: string }[] = [
  { id: 'simdi', label: 'Şimdi' },
  { id: 'sirada', label: 'Sırada' },
  { id: 'rafta', label: 'Rafta' },
  { id: 'bitti', label: 'Bitti' }
]
export const SCOPES = [
  { id: '', label: 'Hepsi' },
  { id: 'kisisel', label: 'Kişisel' },
  { id: 'is', label: 'Unicornary' }
] as const

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function usePersisted(key: string, initial: string): [string, (v: string) => void] {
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

/** Board data, open sessions and the actions on them, polled while mounted. */
export function useBoard() {
  const [data, setData] = React.useState<Board | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [live, setLive] = React.useState<LiveAgent[]>([])
  const [openNames, setOpenNames] = React.useState<Set<string>>(new Set())
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [scope, setScope] = usePersisted('nk-isler-scope', '')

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
    setOpenNames(await openAgentNames().catch(() => new Set<string>()))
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
      window.setTimeout(() => void loadLive(), 2000)
    } catch (e) {
      toast.error(message(e))
    } finally {
      setBusyKey(null)
    }
  }

  const openJob = (job: Job): Promise<void> =>
    run(job.key, async () => {
      const session = (job.sessions ?? []).find((s) => s.tool === 'claude' || s.tool === 'codex')
      if (session) await resumeSession(session, data?.moves)
      else await newSession()
    })

  const rename = async (job: Job, title: string): Promise<void> => {
    const name = title.trim()
    if (!name || name === job.title) return
    try {
      if (job.manual) {
        const item = await board.setItem(job.key, { title: name })
        setData((d) => (d ? { ...d, items: d.items.map((i) => (i.key === job.key ? item : i)) } : d))
      } else {
        const o = await board.setProject(job.key, { title: name })
        setData((d) => (d ? { ...d, overrides: { ...d.overrides, [job.key]: o } } : d))
      }
      toast.message('Ad değiştirildi')
    } catch (e) {
      toast.error(message(e))
    }
  }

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

  return {
    data,
    error,
    live,
    busyKey,
    scope,
    setScope,
    shelves: data ? shelve(data, scope, openJobKeys(data, openNames)) : null,
    load,
    loadLive,
    run,
    openJob,
    rename,
    setLane,
    flipScope
  }
}
export type BoardApi = ReturnType<typeof useBoard>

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

/** Idea box: type or speak, then save it as an idea or split it into jobs (shown before adding). */
export function Capture({ api }: { api: BoardApi }): React.JSX.Element {
  const [text, setText] = React.useState('')
  const [plan, setPlan] = React.useState<(PlanItem & { keep: boolean })[] | null>(null)
  const [planning, setPlanning] = React.useState(false)
  const recorder = useRecorder((t) => setText((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t)))
  const titleOf = (key: string): string =>
    api.data?.projects.find((p) => p.key === key)?.title ??
    api.data?.items.find((i) => i.key === key)?.title ??
    key

  const saveIdea = async (): Promise<void> => {
    const t = text.trim()
    if (!t) return
    try {
      await board.addIdea(t, 'orca')
      setText('')
      toast.message('Fikirlere eklendi')
      void api.load()
    } catch (e) {
      toast.error(message(e))
    }
  }
  const split = async (): Promise<void> => {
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
  const apply = async (): Promise<void> => {
    if (!plan) return
    try {
      const chosen: PlanItem[] = plan
        .filter((p) => p.keep)
        .map((p) => ({ match: p.match, title: p.title, note: p.note, area: p.area, scope: p.scope, lane: p.lane }))
      const res = await board.apply(chosen)
      setPlan(null)
      setText('')
      toast.message(`${res.created} yeni iş, ${res.updated} işe not eklendi`)
      void api.load()
    } catch (e) {
      toast.error(message(e))
    }
  }

  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2 focus-within:border-foreground/30">
      <textarea
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void saveIdea()
          }
        }}
        placeholder="Aklına geleni yaz ya da mikrofona basıp anlat. ⌘↩ fikir olarak kaydeder."
        aria-label="Fikir ya da kafandakiler"
        className="w-full resize-y border-0 bg-transparent text-sm leading-6 outline-none placeholder:text-muted-foreground"
      />
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          aria-label="Sesli not"
          title="Bas, konuş, tekrar bas"
          disabled={recorder.state === 'busy'}
          onClick={() => void recorder.toggle()}
          className={cn(
            'flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-worktree-sidebar-accent disabled:opacity-50',
            recorder.state === 'recording' && 'border-red-500 bg-red-500 text-white hover:bg-red-500'
          )}
        >
          <Mic className="size-3.5" />
          {recorder.state === 'recording'
            ? `Bitir ${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}`
            : recorder.state === 'busy'
              ? 'Yazıya dökülüyor…'
              : 'Konuş'}
        </button>
        <span className="flex-1" />
        <button type="button" className={smallButton} disabled={!text.trim()} onClick={() => void saveIdea()}>
          Fikir olarak kaydet
        </button>
        <button
          type="button"
          className={smallButton}
          disabled={!text.trim() || planning}
          onClick={() => void split()}
          title="Metni işlere böler, eklemeden önce gösterir"
        >
          {planning ? 'Bölünüyor…' : 'İşlere böl'}
        </button>
      </div>
      {plan ? (
        <div className="mt-2 border-t border-border pt-2 text-xs">
          {plan.map((p, i) => (
            <label key={`${p.title}-${i}`} className="flex items-start gap-2 py-1">
              <input
                type="checkbox"
                checked={p.keep}
                onChange={() => setPlan((cur) => cur && cur.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)))}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="text-muted-foreground">
                  {p.match ? `${titleOf(p.match)} işine not` : 'Yeni iş'}, {LANES.find((l) => l.id === p.lane)?.label}
                </span>
                <span className="block text-sm">{p.match ? p.note : p.title}</span>
              </span>
            </label>
          ))}
          <div className="mt-1 flex gap-2">
            <button type="button" className={smallButton} onClick={() => void apply()}>
              Panoya ekle
            </button>
            <button type="button" className={smallButton} onClick={() => setPlan(null)}>
              Vazgeç
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** A job's story: where it stands, what is next, notes, sessions with resume, shelf and group. */
export function JobDetail({ api, job }: { api: BoardApi; job: Job }): React.JSX.Element {
  const notes = api.data?.overrides[job.key]?.notes ?? []
  const lane = api.shelves?.laneOf(job)
  return (
    <div className="text-xs leading-5">
      <label className="mb-2 flex items-center gap-1.5">
        <span className="shrink-0 text-muted-foreground">Ad</span>
        <input
          key={job.key + job.title}
          defaultValue={job.title}
          onBlur={(e) => void api.rename(job, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          aria-label="İşin adı"
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium outline-none hover:border-border focus:border-foreground/40"
        />
      </label>
      {job.where ? <p className="m-0 text-[13px] leading-6">{job.where}</p> : null}
      {job.next ? (
        <p className="m-0 mt-2 rounded-md bg-worktree-sidebar-accent px-2.5 py-1.5 text-[13px] leading-6">
          <span className="font-semibold">Sıradaki:</span> {job.next}
        </p>
      ) : null}
      {notes.length ? (
        <div className="mt-2 text-muted-foreground">
          {notes.slice(0, 4).map((n) => (
            <div key={n.at}>• {n.text}</div>
          ))}
        </div>
      ) : null}
      {(job.done ?? []).length ? (
        <ul className="m-0 mt-2 list-disc pl-4 text-muted-foreground">
          {(job.done ?? []).map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
      {(job.sessions ?? []).slice(0, 6).map((s) => (
        <div key={s.id} className="mt-1.5 flex items-center gap-2">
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
              disabled={api.busyKey === s.id}
              onClick={() => void api.run(s.id, () => resumeSession(s, api.data?.moves))}
            >
              Devam et
            </button>
          ) : null}
        </div>
      ))}
      <div className="mt-3 flex flex-wrap gap-1">
        {LANES.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => void api.setLane(job, l.id)}
            className={cn(smallButton, lane === l.id && 'border-foreground/40 bg-worktree-sidebar-accent')}
          >
            {l.label}
          </button>
        ))}
        <button type="button" className={smallButton} onClick={() => void api.flipScope(job)}>
          {api.data && scopeOf(api.data, job) === 'is' ? '→ Kişisel' : '→ Unicornary'}
        </button>
      </div>
    </div>
  )
}

/** Jobs one of whose sessions is open in Orca now, matched by the session's own (Codex/Claude) name. */
function openJobKeys(data: Board, names: ReadonlySet<string>): Set<string> {
  const keys = new Set<string>()
  if (!names.size) return keys
  for (const job of data.projects) {
    if ((job.sessions ?? []).some((s) => s.title && names.has(bareTitle(s.title)))) keys.add(job.key)
  }
  return keys
}
