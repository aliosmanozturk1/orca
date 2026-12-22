// Nerede Kaldım fork, not for upstream: one finished dictation kept on disk as fine-tuning data.

/** What the renderer hands over when a dictation finishes; the host adds the engine's prompt terms. */
export type NkDictationSample = {
  /** Mono float PCM exactly as fed to the recognizer, before its voice-activity trimming. */
  audio: Float32Array
  sampleRate: number
  /** The recognizer's own words, joined. */
  heard: string
  /** AI cleanup's text, when cleanup ran and returned one. */
  cleaned?: string
  cleanupModel?: string
  sttModel?: string
  language?: string
}

/** 32-bit IEEE float mono WAV: lossless for the float samples the recognizer got. */
export function floatWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 4
  const out = new Uint8Array(44 + dataBytes)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i))
    }
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 32, true)
  ascii(36, 'data')
  view.setUint32(40, dataBytes, true)
  samples.forEach((value, i) => view.setFloat32(44 + i * 4, value, true))
  return out
}


