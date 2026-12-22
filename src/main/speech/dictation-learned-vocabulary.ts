// Nerede Kaldım fork: a dictation vocabulary that teaches itself. It learns the distinctive terms the
// user writes to their agents (Claude and Codex transcripts on this Mac, last 30 days) and the terms AI
// cleanup had to put back into dictated text, and offers the strongest ones to the speech engine's
// context prompt and to cleanup. Everything stays in one local file.
import { createReadStream } from 'node:fs'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { distinctiveTerms } from '../../shared/speech/dictation/dictation-context-terms'
import type { DictationTerm } from '../../shared/speech/dictation/dictation-dictionary'

type Store = {
  updatedAt: number
  written: { term: string; count: number; sessions: number }[]
  corrections: Record<string, number>
}

const REFRESH_MS = 6 * 3600_000
const WINDOW_MS = 30 * 86400_000
const KEEP_WRITTEN = 200
let cache: Store | null = null
let refreshing: Promise<void> | null = null

// No electron import: this module is also reached from the plain-Node backend entry.
function storePath(): string {
  const userData =
    process.env.ORCA_USER_DATA_PATH || join(homedir(), 'Library', 'Application Support', 'orca')
  return join(userData, 'nk-dictation-vocabulary.json')
}

async function load(): Promise<Store> {
  if (cache) {return cache}
  const raw = await readFile(storePath(), 'utf8').catch(() => '')
  try {
    cache = raw ? (JSON.parse(raw) as Store) : null
  } catch {
    cache = null
  }
  cache ??= { updatedAt: 0, written: [], corrections: {} }
  return cache
}

async function save(store: Store): Promise<void> {
  cache = store
  await writeFile(storePath(), JSON.stringify(store), { mode: 0o600 }).catch(() => {})
}

async function recentFiles(root: string, since: number, out: string[], depth = 0): Promise<void> {
  if (depth > 5) {return}
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      await recentFiles(path, since, out, depth + 1)
    } else if (entry.name.endsWith('.jsonl')) {
      const info = await stat(path).catch(() => null)
      if (info && info.mtimeMs >= since) {out.push(path)}
    }
  }
}

function userText(line: string): string {
  // Cheap prefilters before parsing: transcripts are large and mostly tool output.
  if (!line.includes('"user"')) {return ''}
  let row: { type?: string; message?: { role?: string; content?: unknown }; payload?: { type?: string; role?: string; content?: unknown } }
  try {
    row = JSON.parse(line)
  } catch {
    return ''
  }
  const content =
    row.type === 'user' && typeof row.message?.content === 'string'
      ? row.message.content
      : row.type === 'response_item' && row.payload?.type === 'message' && row.payload.role === 'user'
        ? (Array.isArray(row.payload.content) ? row.payload.content : [])
            .map((part: { text?: unknown }) => (typeof part?.text === 'string' ? part.text : ''))
            .join(' ')
        : ''
  // Injected instructions and command wrappers are not what the user wrote.
  return content.trimStart().startsWith('<') ? '' : content
}

async function writtenText(path: string): Promise<string> {
  const lines = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity })
  const parts: string[] = []
  for await (const line of lines) {
    const text = userText(line)
    if (text) {parts.push(text)}
  }
  return parts.join('\n')
}

async function refresh(): Promise<void> {
  const since = Date.now() - WINDOW_MS
  const home = homedir()
  const files: string[] = []
  await recentFiles(join(home, '.claude', 'projects'), since, files)
  for (const codexHome of ['.codex', '.codex-work']) {
    await recentFiles(join(home, codexHome, 'sessions'), since, files)
  }
  const counts = new Map<string, { count: number; sessions: number }>()
  for (const file of files) {
    const text = await writtenText(file).catch(() => '')
    if (!text) {continue}
    const seen = new Set<string>()
    for (const term of distinctiveTerms(text, 400)) {
      const lower = term.toLowerCase()
      const entry = counts.get(term) ?? { count: 0, sessions: 0 }
      entry.count += text.split(term).length - 1
      if (!seen.has(lower)) {entry.sessions += 1}
      seen.add(lower)
      counts.set(term, entry)
    }
  }
  const written = [...counts.entries()]
    // A term the user wrote in two or more conversations, or often in one, is theirs.
    .filter(([, e]) => e.sessions >= 2 || e.count >= 5)
    .sort((a, b) => b[1].sessions * 3 + b[1].count - (a[1].sessions * 3 + a[1].count))
    .slice(0, KEEP_WRITTEN)
    .map(([term, e]) => ({ term, ...e }))
  const store = await load()
  await save({ ...store, updatedAt: Date.now(), written })
}

/** Refreshes the learned vocabulary in the background when it is older than six hours. */
export function refreshLearnedVocabularySoon(): void {
  if (refreshing) {return}
  refreshing = (async () => {
    const store = await load()
    if (Date.now() - store.updatedAt > REFRESH_MS) {await refresh()}
  })()
    .catch(() => {})
    .finally(() => {
      refreshing = null
    })
}

/** The strongest learned terms, corrections first. */
export async function learnedDictationTerms(limit: number): Promise<DictationTerm[]> {
  refreshLearnedVocabularySoon()
  const store = await load()
  const corrected = Object.entries(store.corrections)
    .sort((a, b) => b[1] - a[1])
    .map(([term]) => term)
  const terms = [...new Set([...corrected, ...store.written.map((w) => w.term)])].slice(0, limit)
  return terms.map((term) => ({ term, hint: true as const }))
}

/** Terms cleanup put into dictated text that the recognizer had missed: learn them. */
export async function recordCleanupCorrections(heard: string, cleaned: string): Promise<void> {
  const heardLower = heard.toLowerCase()
  const added = distinctiveTerms(cleaned, 20).filter((term) => !heardLower.includes(term.toLowerCase()))
  if (!added.length) {return}
  const store = await load()
  const corrections = { ...store.corrections }
  for (const term of added) {corrections[term] = (corrections[term] ?? 0) + 1}
  await save({ ...store, corrections })
}
