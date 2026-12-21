// Nerede Kaldım fork. macOS counts a LaunchAgent that an app bootstraps as one of the app's
// "attributed services": when the app quits, loginwindow force-quits it with its subordinate
// processes ~1 s later, SIGTERMs the terminal service, and every agent in it dies. A job that a
// launchd kicker (its own coalition, no app) bootstraps is attributed to nobody and outlives the
// app, like the terminals on a headless Orca server. The kicker is a QueueDirectories agent: the
// app drops the job plist in its queue and waits for the result; any failure keeps the direct path.
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { runProcess } from '@orca/process-host'

const KICKER_LABEL = 'com.nk.orca.daemon-kicker'

type BootstrapResult = { code: number | null; timedOut: boolean }

const SCRIPT = `#!/bin/sh
# Bootstraps each queued Orca terminal-service job outside Orca's coalition.
dir="$(cd "$(dirname "$0")" && pwd)"
for f in "$dir"/queue/*.plist; do
  [ -f "$f" ] || continue
  id="$(basename "$f" .plist)"
  /bin/launchctl bootstrap "gui/$(id -u)" "$f" >/dev/null 2>&1
  code=$?
  rm -f "$f"
  printf '%s' "$code" > "$dir/results/$id.tmp" && mv "$dir/results/$id.tmp" "$dir/results/$id"
done
`

function kickerPlist(root: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${KICKER_LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>${join(root, 'kick.sh')}</string></array>
<key>QueueDirectories</key><array><string>${join(root, 'queue')}</string></array>
<key>AbandonProcessGroup</key><true/>
</dict></plist>
`
}

async function ensureKicker(root: string, domain: string): Promise<boolean> {
  await mkdir(join(root, 'queue'), { recursive: true, mode: 0o700 })
  await mkdir(join(root, 'results'), { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  const script = join(root, 'kick.sh')
  if ((await readFile(script, 'utf8').catch(() => '')) !== SCRIPT) {
    await writeFile(script, SCRIPT, { mode: 0o700 })
  }
  const plist = join(root, `${KICKER_LABEL}.plist`)
  const wanted = kickerPlist(root)
  const changed = (await readFile(plist, 'utf8').catch(() => '')) !== wanted
  if (changed) {
    await writeFile(plist, wanted, { mode: 0o600 })
  }
  const service = `${domain}/${KICKER_LABEL}`
  const loaded =
    (await runProcess({ program: '/bin/launchctl', args: ['print', service], timeoutMs: 5_000, maxOutputBytes: 65536 }))
      .code === 0
  if (loaded && !changed) {
    return true
  }
  if (loaded) {
    await runProcess({ program: '/bin/launchctl', args: ['bootout', service], timeoutMs: 5_000, maxOutputBytes: 8192 })
  }
  const boot = await runProcess({
    program: '/bin/launchctl',
    args: ['bootstrap', domain, plist],
    timeoutMs: 5_000,
    maxOutputBytes: 8192
  })
  return boot.code === 0
}

/** Bootstrap the job through the kicker; null when the kicker is unavailable (caller bootstraps directly). */
export async function bootstrapViaNkKicker(
  userDataPath: string,
  domain: string,
  jobPath: string,
  timeoutMs: number
): Promise<BootstrapResult | null> {
  const root = join(userDataPath, 'daemon-host', 'macos', 'nk-kicker')
  try {
    if (!(await ensureKicker(root, domain))) {
      return null
    }
    const id = randomUUID()
    const result = join(root, 'results', id)
    const staged = join(root, `${id}.staging`)
    // Stage then move, so the kicker never reads a half-written job (it holds credentials: 0600).
    await copyFile(jobPath, staged)
    await chmod(staged, 0o600)
    await runProcess({ program: '/bin/mv', args: [staged, join(root, 'queue', `${id}.plist`)], timeoutMs: 5_000, maxOutputBytes: 8192 })
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const code = await readFile(result, 'utf8').catch(() => null)
      if (code !== null) {
        await rm(result, { force: true }).catch(() => {})
        return { code: Number.parseInt(code, 10), timedOut: false }
      }
      await delay(100)
    }
    // The kicker never answered: take the job back so the direct bootstrap cannot race it.
    const pending = join(root, 'queue', `${id}.plist`)
    const stillQueued = await readFile(pending).then(() => true, () => false)
    if (stillQueued) {
      await rm(pending, { force: true }).catch(() => {})
      return null
    }
    return { code: null, timedOut: true }
  } catch {
    return null
  }
}
