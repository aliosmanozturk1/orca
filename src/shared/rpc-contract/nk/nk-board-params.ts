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
