// Nerede Kaldım fork: the app shell. The rail shows the apps the board server lists (data/apps.json on
// the mini); one opens as a full page over the main area, in Orca's own browser tab, or natively.
import React from 'react'
import { openWorkspaceBrowserTab } from '@/lib/browser/workspace/workspace-browser-tab-open'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { boardServer } from './nk-board'
import { homeWorkspace } from './nk-orca'

export type ShellApp = {
  id: string
  title: string
  icon?: string
  /** native: built into the fork; frame: full page in the shell; tab: Orca browser tab (sites that refuse frames). */
  open: 'native' | 'frame' | 'tab'
  url: string
  desc?: string
}

export const BOARD_APP_ID = 'nerede-kaldim'
const FALLBACK: ShellApp[] = [{ id: BOARD_APP_ID, title: 'Nerede kaldım', icon: 'flag', open: 'native', url: '/' }]
const CACHE_KEY = 'nk-shell-apps'

// ---- which shell page is open (null: Orca as usual)
let page: string | null = null
const listeners = new Set<() => void>()
export function setNkPage(id: string | null): void {
  page = id
  listeners.forEach((l) => l())
}
export function useNkPage(): string | null {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => page
  )
}

export function appUrl(app: ShellApp): string {
  return new URL(app.url, boardServer() + '/').toString()
}

/** The URL a shell page loads, marked so the page knows Orca can open files for it. */
export function frameUrl(app: ShellApp): string {
  const url = new URL(appUrl(app))
  url.searchParams.set('in', 'orca')
  return url.toString()
}

// Shell pages on the board server may ask Orca to open a model file in its default app (the slicer) or
// show it in Finder. Only model files under this Mac's home folder are accepted.
const OPENABLE = /\.(stl|3mf)$/i
export function useShellFileBridge(): void {
  React.useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      let origin: string
      try {
        origin = new URL(boardServer()).origin
      } catch {
        return
      }
      const data = e.data as { type?: string; path?: unknown } | null
      if (e.origin !== origin || !data || typeof data.path !== 'string') return
      const path = data.path
      const home = path.match(/^\/Users\/[^/]+\//)
      if (!home || path.includes('/../') || !OPENABLE.test(path)) return
      if (data.type === 'nk-open-file') {
        void window.api.shell.openFilePath(path, LOCAL_EXECUTION_HOST_ID)
      } else if (data.type === 'nk-reveal-file') {
        void window.api.shell.openInFileManager(path, LOCAL_EXECUTION_HOST_ID)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
}

function cached(): ShellApp[] {
  try {
    const list = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '') as ShellApp[]
    return Array.isArray(list) && list.length ? list : FALLBACK
  } catch {
    return FALLBACK
  }
}

/** The app list, shown from the last copy at once and refreshed from the mini on mount, focus and every 10 minutes. */
export function useShellApps(): ShellApp[] {
  const [apps, setApps] = React.useState<ShellApp[]>(cached)
  React.useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const res = await fetch(boardServer() + '/api/apps')
        const data = (await res.json()) as { apps?: ShellApp[] }
        if (res.ok && Array.isArray(data.apps) && data.apps.length) {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data.apps))
          setApps(data.apps)
        }
      } catch {
        // Offline mini: keep the last list.
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 10 * 60_000)
    const onFocus = (): void => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [])
  return apps
}

/** Opens a site in an Orca browser tab of the hidden Desktop workspace. */
export async function openInOrcaBrowser(url: string): Promise<void> {
  const home = await homeWorkspace()
  activateAndRevealWorktree(home.worktreeId)
  await openWorkspaceBrowserTab({ workspaceId: home.worktreeId, url, intent: { kind: 'url' } })
}
