// Nerede Kaldım fork: the phone's İşler and Üs read the board server through the desktop, because the
// phone's page may only talk to its computer (its CSP allows connect-src 'self').
import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const NkBoardParams = lazyZodSchema(() =>
  z.object({
    // Only the board server's API; the desktop adds the server's address itself.
    path: z
      .string()
      .min(5)
      .max(300)
      .regex(/^\/api\/[A-Za-z0-9_./%-]*$/)
      .refine((p) => !p.includes('..')),
    body: z.unknown().optional()
  })
)

/** An agent session from the board, to continue on the desktop (or bring forward if it is open). */
export const NkResumeParams = lazyZodSchema(() =>
  z.object({
    tool: z.enum(['claude', 'codex']),
    id: z.string().regex(/^[0-9A-Za-z-]{8,64}$/),
    title: z.string().max(300),
    cwd: z.string().max(1000),
    machine: z.enum(['air', 'mini']),
    via: z.string().max(40).nullable().optional(),
    /** The transcript on this Mac; Orca's own resume picks the account (e.g. ~/.codex-work) by it. */
    path: z.string().max(4000).optional()
  })
)
