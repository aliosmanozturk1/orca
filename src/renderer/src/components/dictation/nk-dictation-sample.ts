// Nerede Kaldım fork, not for upstream: hands a finished dictation to the host to keep as
// fine-tuning data. Fire and forget: it never delays or breaks dictation.
import { useAppStore } from '@/store'
import { DICTATION_SAMPLE_RATE } from '../../../../shared/rpc-contract/speech/speech-params'
import type { DictationKeptRecording } from './dictation-kept-recording'

export function saveDictationSample(kept: DictationKeptRecording | null): void {
  const save = window.api.speech.nkSaveDictationSample
  if (!save || !kept || !kept.chunks.length || !kept.heard.trim()) {
    return
  }
  const length = kept.chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const audio = new Float32Array(length)
  let offset = 0
  for (const chunk of kept.chunks) {
    audio.set(chunk, offset)
    offset += chunk.length
  }
  const voice = useAppStore.getState().settings?.voice
  void save({
    audio,
    sampleRate: DICTATION_SAMPLE_RATE,
    heard: kept.heard,
    ...(kept.cleaned ? { cleaned: kept.cleaned, cleanupModel: kept.cleanupModel } : {}),
    ...(voice?.sttModel ? { sttModel: voice.sttModel } : {}),
    ...(voice?.dictationLanguage ? { language: voice.dictationLanguage } : {})
  }).catch((error: unknown) => {
    console.warn('[nk-dictation-sample] not saved:', error)
  })
}
