// Nerede Kaldım fork: continue a board session on this Mac from the phone. It is opened in the hidden
// ~/Desktop workspace (where İşler opens sessions) or brought forward when it already runs there; a
// session moved into a project opens in its new place through nk-move-session.py.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { NkResumeParams } from '../../../../../shared/rpc-contract/nk/nk-board-params'
import { defineMethod } from '../../core'
import { callerContext, withExecutionHostAgentPresentation } from '../terminal/agent-session'

const HOME = homedir()
const MINI_SSH = 'macmini-local'

function orcaCli(): string {
  const bundled = join(process.resourcesPath ?? '', 'bin', 'orca')
  return existsSync(bundled) ? bundled : '/opt/homebrew/bin/orca'
}

function run(file: string, args: string[], timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {reject(new Error((stderr || error.message).trim().slice(0, 400)))}
      else {resolve(stdout)}
    })
  })
}

async function orca(args: string[]): Promise<Record<string, unknown>> {
  const out = await run(orcaCli(), [...args, '--json'])
  const parsed = JSON.parse(out) as { result?: Record<string, unknown> }
  return parsed.result ?? {}
}

function quote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`
}

function bare(title: string): string {
  return title.replace(/\s*\|[^|]*$/, '').trim()
}

function sameName(a: string, b: string): boolean {
  const x = bare(a).slice(0, 48)
  const y = bare(b).slice(0, 48)
  return x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x))
}

type PsAgent = { address?: string; paneKey?: string; agentType?: string; hasLivePty?: boolean; conversationName?: string }
type PsWorktree = { worktreeId: string; path: string; hostId?: string; agents?: PsAgent[] }

export const NK_RESUME_METHODS = [
  defineMethod({
    name: 'nk.resume',
    permission: 'workspace',
    share: 'not-shared',
    params: NkResumeParams,
    handler: async (s, context) => {
      const ps = (await orca(['worktree', 'ps'])) as { worktrees?: PsWorktree[] }
      const home = (ps.worktrees ?? []).find(
        (w) => (!w.hostId || w.hostId === 'local') && w.path === join(HOME, 'Desktop')
      )
      if (!home) {throw new Error('Masaüstü Orca’da proje değil')}

      const moves = (() => {
        try {
          return JSON.parse(readFileSync(join(HOME, '.nerede-kaldim', 'moves.json'), 'utf8')) as Record<string, unknown>
        } catch {
          return {}
        }
      })()
      if (moves[s.id]) {
        await run('/usr/bin/python3', [join(HOME, '.nerede-kaldim', 'nk-move-session.py'), '--open', s.id], 60_000)
        return { worktreeId: null, paneKey: null, moved: true }
      }

      const open = (home.agents ?? []).find(
        (a) => a.address && a.hasLivePty !== false && a.agentType === s.tool && sameName(a.conversationName ?? '', s.title)
      )
      if (open) {return { worktreeId: home.worktreeId, paneKey: open.paneKey ?? null, moved: false }}

      const cwd = s.cwd.replace(/^~(?=\/|$)/, HOME)
      // A session of this Mac resumes the way Orca resumes its own, so Orca knows it as an agent and
      // brings it back after a restart: in the project of its folder, or the home workspace.
      const workCodex = s.via === 'work' || (s.path ?? '').includes('/.codex-work/')
      // ~/.codex-work stays on the plain terminal: see isWorkCodex in the renderer's nk-orca.ts.
      if (s.machine === 'air' && s.path && !(s.tool === 'codex' && workCodex)) {
        const target =
          (ps.worktrees ?? []).find((w) => (!w.hostId || w.hostId === 'local') && w.path === cwd) ??
          (cwd === home.path ? home : null)
        if (target) {
          const worktree = `id:${target.worktreeId}`
          await context.runtime.ensureAgentSession(
            withExecutionHostAgentPresentation(
              {
                kind: 'explicit' as const,
                worktree,
                agent: s.tool,
                providerSession: { key: 'session_id' as const, id: s.id, transcriptPath: s.path },
                presentation: 'background' as const
              },
              context.clientKind
            ),
            await callerContext(context, worktree)
          )
          return { worktreeId: target.worktreeId, paneKey: null, moved: false }
        }
      }
      const resume =
        s.tool === 'codex'
          ? `${workCodex ? 'CODEX_HOME=~/.codex-work ' : ''}codex resume ${s.id}`
          : `claude --resume ${s.id}`
      const command =
        s.machine === 'mini'
          ? `ssh -t ${MINI_SSH} ${quote(`cd ${quote(cwd)} && ${resume}`)}`
          : `cd ${quote(cwd)} && ${resume}`
      await orca([
        'terminal', 'create',
        '--worktree', `id:${home.worktreeId}`,
        '--title', bare(s.title).slice(0, 80) || 'Oturum',
        '--command', command
      ])
      return { worktreeId: home.worktreeId, paneKey: null, moved: false }
    }
  })
]
