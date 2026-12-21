// Nerede Kaldım fork: the desktop methods the phone's İşler uses (src/main/runtime/rpc/methods/nk/).
import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

/** A board server API path, read by the desktop: `{ data }` is the server's JSON. */
export const nkBoardRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'nk.board',
    method: 'nk.board',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('nk-board', z.object({ data: z.unknown() }))
  })
)

/** Continue a board session on the desktop; where it opened, so the phone can follow. */
export const nkResumeWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'nk.resume',
    method: 'nk.resume',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'nk-resume',
      z.object({ worktreeId: z.string().nullable(), paneKey: z.string().nullable(), moved: z.boolean() })
    )
  })
)
