// Nerede Kaldım fork: a narrow proxy from the paired phone to the Nerede Kaldım board server (tailnet).
import { NkBoardParams } from '../../../../../shared/rpc-contract/nk/nk-board-params'
import { defineMethod } from '../../core'

const BOARD_SERVER = (process.env.NK_BOARD_URL || 'https://mac-mini.olm-pyruvate.ts.net:8448').replace(/\/+$/, '')
const TIMEOUT_MS = 20_000

export const NK_BOARD_METHODS = [
  defineMethod({
    name: 'nk.board',
    permission: 'workspace',
    share: 'not-shared',
    params: NkBoardParams,
    handler: async ({ path, body }) => {
      const res = await fetch(BOARD_SERVER + path, {
        ...(body === undefined
          ? {}
          : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      const data: unknown = await res.json().catch(() => ({}))
      if (!res.ok) {
        const reason =
          data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : ''
        throw new Error(`Pano sunucusu ${res.status} döndü${reason ? `: ${reason}` : ''}`)
      }
      return { data }
    }
  })
]
