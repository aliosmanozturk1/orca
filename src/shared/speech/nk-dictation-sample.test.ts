import { describe, expect, it } from 'vitest'
import { floatWav } from './nk-dictation-sample'

describe('floatWav', () => {
  it('writes a 32-bit float mono WAV that keeps the samples exactly', () => {
    const samples = new Float32Array([0, 0.5, -0.25, 1])
    const wav = floatWav(samples, 16_000)
    const view = new DataView(wav.buffer)
    const ascii = (at: number, n: number): string =>
      String.fromCharCode(...wav.subarray(at, at + n))
    expect(ascii(0, 4)).toBe('RIFF')
    expect(ascii(8, 4)).toBe('WAVE')
    expect(view.getUint16(20, true)).toBe(3)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint32(40, true)).toBe(16)
    expect([0, 1, 2, 3].map((i) => view.getFloat32(44 + i * 4, true))).toEqual([0, 0.5, -0.25, 1])
  })
})
