// Nerede Kaldım fork, not for upstream: every finished dictation is written to the local disk as a
// fine-tuning sample, a 32-bit float WAV and a JSON beside it. Nothing is uploaded. Turned off by a
// `.kayit-kapali` file in the target folder. Failures are logged and never reach dictation.
import { randomUUID } from 'node:crypto'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { floatWav, type NkDictationSample } from '../../shared/speech/nk-dictation-sample'
import { latestDictationPromptTerms } from './nk-dictation-prompt-terms'

const ROOT = join(homedir(), 'Desktop', 'Projects', 'Personal', 'ses-toplama')
const MAX_SAMPLES = 16_000 * 60 * 15


function localDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

async function save(sample: NkDictationSample): Promise<void> {
  if (await access(join(ROOT, '.kayit-kapali')).then(() => true, () => false)) {
    return
  }
  const audio = sample.audio.subarray(0, MAX_SAMPLES)
  if (!audio.length || !sample.heard.trim()) {
    return
  }
  const now = new Date()
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const id = `${stamp}-${randomUUID().slice(0, 8)}`
  const dir = join(ROOT, 'kayitlar', localDay(now))
  await mkdir(dir, { recursive: true })
  // Recordings are personal data: keep them out of any repository this folder may become.
  await writeFile(join(ROOT, 'kayitlar', '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {})
  await writeFile(join(dir, `${id}.wav`), floatWav(audio, sample.sampleRate), { mode: 0o600 })
  const meta = {
    id,
    at: now.toISOString(),
    durationSeconds: Math.round((audio.length / sample.sampleRate) * 100) / 100,
    sampleRate: sample.sampleRate,
    sampleFormat: 'float32-mono',
    heard: sample.heard,
    cleaned: sample.cleaned ?? null,
    sttModel: sample.sttModel ?? null,
    language: sample.language || null,
    promptTerms: latestDictationPromptTerms(),
    cleanupModel: sample.cleanupModel ?? null
  }
  await writeFile(join(dir, `${id}.json`), `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 })
}

export function registerNkDictationSampleHandler(): void {
  ipcMain.handle('speech:nkSaveDictationSample', (_event, sample: NkDictationSample) => {
    if (!(sample?.audio instanceof Float32Array) || typeof sample.heard !== 'string') {
      return
    }
    // Answer at once; the write runs on its own and only ever logs.
    void save(sample).catch((error: unknown) => {
      console.warn('[nk-dictation-sample] could not save a dictation sample:', error)
    })
  })
}
