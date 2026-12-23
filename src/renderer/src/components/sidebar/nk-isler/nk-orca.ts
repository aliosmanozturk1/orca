// Nerede Kaldım fork: what the İşler section asks Orca to do, through Orca's own runtime calls
// and its new-agent launcher (the same path the "New agent" shortcut takes).
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { captureAgentTabLaunchContext } from '@/lib/agent-session/launch/pane/agent-tab-launch-context'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store'
import { startThread } from '../threads/start-thread'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Move, Session } from './nk-board'

const LOCAL = { kind: 'local' } as const
const MINI_SSH = 'macmini-local'

type PsAgent = {
  address?: string | null
  conversationName?: string | null
  displayName?: string | null
  taskTitle?: string | null
  prompt?: string | null
  state: string
  agentType?: string | null
  hasLivePty?: boolean
}
type PsWorktree = { worktreeId: string; path: string; hostId?: string; agents?: PsAgent[] }

export type LiveAgent = { terminalId: string; title: string; state: string; agent: string }

/** The folder workspace for project-less work: ~/Desktop on this Mac (hidden from Projects). */
export async function homeWorkspace(): Promise<PsWorktree> {
  const { worktrees } = await callRuntimeRpc<{ worktrees: PsWorktree[] }>(LOCAL, 'worktree.ps', {})
  const home = worktrees.find(
    (w) => (!w.hostId || w.hostId === 'local') && /^\/Users\/[^/]+\/Desktop$/.test(w.path)
  )
  if (!home) {
    throw new Error('Masaüstü Orca’da proje değil: orca repo add --path ~/Desktop --kind folder')
  }
  return home
}

export async function liveAgents(): Promise<LiveAgent[]> {
  const home = await homeWorkspace()
  return (home.agents ?? [])
    .filter((a) => a.address && a.hasLivePty !== false)
    .map((a) => ({
      terminalId: a.address as string,
      title:
        a.conversationName || a.displayName || a.taskTitle || a.prompt?.slice(0, 70) || 'Yeni oturum',
      state: a.state,
      agent: a.agentType ?? 'claude'
    }))
}

/**
 * The names of every agent with a live terminal, on this Mac and on each paired machine (the mini):
 * a job with one of them open belongs on the Now shelf. Unreachable hosts are skipped.
 */
export async function openAgentNames(): Promise<Set<string>> {
  const targets = [
    LOCAL,
    ...(useAppStore.getState().runtimeEnvironments ?? [])
      .filter((e) => !e.id.startsWith('wsl:'))
      .map((e) => ({ kind: 'environment' as const, environmentId: e.id }))
  ]
  const names = new Set<string>()
  await Promise.all(
    targets.map(async (target) => {
      const reply = await callRuntimeRpc<{ worktrees: PsWorktree[] }>(target, 'worktree.ps', {}, {
        background: true
      }).catch(() => null)
      for (const w of reply?.worktrees ?? []) {
        for (const a of w.agents ?? []) {
          if (!a.address || a.hasLivePty === false) continue
          const name = a.conversationName || a.displayName || a.taskTitle
          if (name) names.add(bareTitle(name))
        }
      }
    })
  )
  return names
}

export async function focusTerminal(terminalId: string): Promise<void> {
  await callRuntimeRpc(LOCAL, 'terminal.focus', { terminal: terminalId, navigation: 'host' })
}

function quote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`
}

function homeDir(home: PsWorktree): string {
  return home.path.replace(/\/Desktop$/, '')
}

/** A plain terminal in the home workspace running `command`, brought to the front. */
async function runInTerminal(home: PsWorktree, command: string, title: string): Promise<void> {
  const answer = await callRuntimeRpc<{ terminal: { handle: string } }>(LOCAL, 'terminal.create', {
    worktree: `id:${home.worktreeId}`,
    command,
    title: title.slice(0, 80),
    presentation: 'background'
  })
  await focusTerminal(answer.terminal.handle)
}

/** Runs a helper command in a hidden terminal of the home workspace and closes it once it is done. */
async function runHidden(home: PsWorktree, command: string): Promise<void> {
  const answer = await callRuntimeRpc<{ terminal: { handle: string } }>(LOCAL, 'terminal.create', {
    worktree: `id:${home.worktreeId}`,
    command: `${command}; exit`,
    title: 'Nerede kaldım',
    presentation: 'background'
  })
  window.setTimeout(() => {
    void callRuntimeRpc(LOCAL, 'terminal.close', { terminal: answer.terminal.handle }).catch(() => undefined)
  }, 30_000)
}

/**
 * Continue an earlier agent session in Orca, on the machine and in the folder it ran in. A session moved
 * into a project (see moveSession) opens there instead, or is brought forward if it is already open.
 */
/**
 * A session of this Mac, resumed the way Orca resumes its own (terminal.ensureAgentSession): Orca then
 * knows it as an agent session, brings it back after a restart, and answers with the open terminal
 * when it already runs. It opens in the project whose folder it ran in, or the home workspace for
 * ~/Desktop; anywhere else it falls back to a plain terminal (false).
 */
async function resumeAsOrcaAgent(home: PsWorktree, s: Session): Promise<boolean> {
  if (s.machine === 'mini' || (s.tool !== 'claude' && s.tool !== 'codex')) return false
  // ~/.codex-work sessions keep the plain `CODEX_HOME=… codex resume` terminal: once such a pane's
  // Codex exits, Orca records the pane as the system account and ensureAgentSession would start a
  // fresh Codex in ~/.codex there. The terminal service now outlives Orca, so the plain terminal lasts.
  if (s.tool === 'codex' && (!s.path || isWorkCodex(s))) return false
  const cwd = s.cwd.replace(/^~(?=\/|$)/, homeDir(home))
  const { worktrees } = await callRuntimeRpc<{ worktrees: PsWorktree[] }>(LOCAL, 'worktree.ps', {})
  const target =
    worktrees.find((w) => (!w.hostId || w.hostId === 'local') && w.path === cwd) ??
    (cwd === home.path ? home : null)
  if (!target) return false
  const answer = await callRuntimeRpc<{ terminal: { handle: string } }>(LOCAL, 'terminal.ensureAgentSession', {
    kind: 'explicit',
    worktree: `id:${target.worktreeId}`,
    agent: s.tool,
    providerSession: { key: 'session_id', id: s.id, ...(s.path ? { transcriptPath: s.path } : {}) },
    presentation: 'focused'
  })
  activateAndRevealWorktree(target.worktreeId)
  await focusTerminal(answer.terminal.handle)
  return true
}

function isWorkCodex(s: Session): boolean {
  return s.via === 'work' || (s.path ?? '').includes('/.codex-work/')
}

/** Orca appends the folder to an agent's name ("… | Desktop"). */
export function bareTitle(title: string): string {
  return title.replace(/\s*\|[^|]*$/, '').trim()
}

function sameName(a: string, b: string): boolean {
  const x = bareTitle(a).slice(0, 48)
  const y = bareTitle(b).slice(0, 48)
  return x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x))
}

/** A terminal of the home workspace already running this session, so a click does not open a second copy. */
async function openTerminalFor(home: PsWorktree, s: Session): Promise<string | null> {
  const agent = (home.agents ?? []).find(
    (a) =>
      a.address &&
      a.hasLivePty !== false &&
      (a.agentType ?? '') === s.tool &&
      sameName(a.conversationName || a.displayName || a.taskTitle || a.prompt || '', s.title)
  )
  if (agent?.address) return agent.address
  // Sessions on the mini run over ssh, which Orca does not see as an agent; their tab carries the title.
  const { terminals } = await callRuntimeRpc<{ terminals: { handle: string; title: string | null }[] }>(
    LOCAL,
    'terminal.list',
    { worktree: `id:${home.worktreeId}`, includeVisualLayouts: false, includePreview: false }
  )
  return terminals.find((t) => t.title && sameName(t.title, s.title) && s.machine === 'mini')?.handle ?? null
}

export async function resumeSession(s: Session, moves?: Record<string, Move>): Promise<void> {
  const home = await homeWorkspace()
  const open = await openTerminalFor(home, s).catch(() => null)
  if (open) {
    await focusTerminal(open)
    return
  }
  if (moves?.[s.id]) {
    await runHidden(home, `python3 ~/.nerede-kaldim/nk-move-session.py --open ${quote(s.id)}`)
    return
  }
  if (await resumeAsOrcaAgent(home, s)) {
    return
  }
  const cwd = s.cwd.replace(/^~(?=\/|$)/, homeDir(home))
  const resume =
    s.tool === 'codex'
      ? `${isWorkCodex(s) ? 'CODEX_HOME=~/.codex-work ' : ''}codex resume ${s.id}`
      : `claude --resume ${s.id}`
  if (s.machine === 'mini') {
    await runInTerminal(home, `ssh -t ${MINI_SSH} ${quote(`cd ${quote(cwd)} && ${resume}`)}`, s.title)
    return
  }
  if (s.tool !== 'claude') {
    await runInTerminal(home, `cd ${quote(cwd)} && ${resume}`, s.title)
    return
  }
  activateAndRevealWorktree(home.worktreeId)
  launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    ...captureAgentTabLaunchContext(home.worktreeId),
    agent: 'claude',
    worktreeId: home.worktreeId,
    agentArgs: `--resume ${s.id}`,
    initialCwd: cwd,
    launchSource: 'sidebar'
  })
}

/** A fresh Claude in the home workspace. */
/** Where a new project-less session runs: this Mac, or the paired Mac mini's own Desktop. */
export type SessionMachine = 'air' | 'mini'

/** The paired mini environment (the first non-WSL one whose name mentions "mini"). */
function miniEnvironment(): { kind: 'environment'; environmentId: string } | null {
  const env = (useAppStore.getState().runtimeEnvironments ?? []).find(
    (e) => !e.id.startsWith('wsl:') && /mini/i.test(`${(e as { name?: string }).name ?? ''} ${e.id}`)
  )
  return env ? { kind: 'environment', environmentId: env.id } : null
}

/** The agents and accounts a new session can start with; `command` runs in a terminal of the home folder. */
export const SESSION_AGENTS = [
  { id: 'claude', label: 'Claude', command: null },
  { id: 'claude2', label: 'Claude 2', command: 'CLAUDE_CONFIG_DIR=~/.claude-ikinci claude' },
  { id: 'claude-external', label: 'Claude external', command: 'CLAUDE_CONFIG_DIR=~/.claude-external claude' },
  { id: 'claude-beyza', label: 'Claude beyza', command: 'CLAUDE_CONFIG_DIR=~/.claude-beyza claude' },
  { id: 'codex', label: 'Codex', command: 'codex' },
  { id: 'codex-work', label: 'Codex work', command: 'CODEX_HOME=~/.codex-work codex' },
  { id: 'agy', label: 'agy', command: 'agy' },
  { id: 'agy-work', label: 'agy work', command: 'agy-work' }
] as const
export type SessionAgentId = (typeof SESSION_AGENTS)[number]['id']

/** A profile folder this machine lacks would start a fresh, signed-out profile: say so instead. */
function profileGuarded(command: string): string {
  const dir = /^(?:CLAUDE_CONFIG_DIR|CODEX_HOME)=(~\/\.[\w-]+) /.exec(command)?.[1]
  return dir
    ? `if [ -d ${dir} ]; then ${command}; else echo "Bu makinede ${dir} profili yok; önce orada giriş yapılmalı."; fi`
    : command
}

async function miniHome(): Promise<{ env: { kind: 'environment'; environmentId: string }; home: PsWorktree }> {
  const env = miniEnvironment()
  if (!env) throw new Error('Mac mini Orca’ya bağlı değil.')
  const { worktrees } = await callRuntimeRpc<{ worktrees: PsWorktree[] }>(env, 'worktree.ps', {})
  const home = worktrees.find((w) => /^\/Users\/[^/]+\/Desktop$/.test(w.path))
  if (!home) {
    throw new Error('Mini’nin Masaüstü Orca’da proje değil: orca repo add --environment <mini> --path ~/Desktop --kind folder')
  }
  return { env, home }
}

/**
 * A new session on this Mac or the mini, in the hidden Desktop workspace. Plain Claude starts the way
 * Orca starts its own (chat or terminal, as set); other agents and accounts start as their command in a
 * terminal there, where Orca's hooks still pick them up.
 */
export async function newSession(machine: SessionMachine = 'air', agentId: SessionAgentId = 'claude'): Promise<void> {
  const agent = SESSION_AGENTS.find((a) => a.id === agentId) ?? SESSION_AGENTS[0]
  if (machine === 'mini') {
    const { env, home } = await miniHome()
    if (!agent.command) {
      await startThread({ id: home.worktreeId, hostId: toRuntimeExecutionHostId(env.environmentId) }, () => false)
      return
    }
    await callRuntimeRpc(env, 'terminal.create', {
      worktree: `id:${home.worktreeId}`,
      command: profileGuarded(agent.command),
      title: agent.label
    })
    activateAndRevealWorktree(home.worktreeId, { executionHostId: toRuntimeExecutionHostId(env.environmentId) })
    return
  }
  if (agent.command) {
    await runInTerminal(await homeWorkspace(), profileGuarded(agent.command), agent.label)
    return
  }
  const home = await homeWorkspace()
  activateAndRevealWorktree(home.worktreeId)
  launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    ...captureAgentTabLaunchContext(home.worktreeId),
    agent: 'claude',
    worktreeId: home.worktreeId,
    launchSource: 'sidebar'
  })
}

export type MoveMode = 'project' | 'mini-project' | 'mini'

/**
 * Moves an open project-less agent session somewhere permanent with ~/.nerede-kaldim/nk-move-session.py,
 * in a visible terminal so each step shows. The script closes the old terminal before resuming.
 */
export async function moveSession(agent: LiveAgent, mode: MoveMode, name: string): Promise<void> {
  const home = await homeWorkspace()
  const args = [
    '--mode', mode,
    '--tool', agent.agent,
    '--title', agent.title,
    '--cwd', home.path,
    '--terminal', agent.terminalId,
    ...(mode === 'mini' ? [] : ['--name', name])
  ].map(quote)
  await runInTerminal(home, `python3 ~/.nerede-kaldim/nk-move-session.py ${args.join(' ')}`, 'Oturumu taşı')
}

/** A folder name from a session title: lower case, ASCII, dashes. */
export function folderName(title: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' }
  return title
    .replace(/\s*\|[^|]*$/, '')
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

