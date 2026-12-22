// Nerede Kaldım fork: the extra terms a dictation starts and cleans up with, kept out of the IPC file.
import { distinctiveTerms } from '../../shared/speech/dictation/dictation-context-terms'
import {
  dictationTermsFor,
  type DictationTerm
} from '../../shared/speech/dictation/dictation-dictionary'
import type { DictationContext, VoiceSettings } from '../../shared/speech/speech-types'
import { learnedDictationTerms } from './dictation-learned-vocabulary'
import { rememberDictationPromptTerms } from './nk-dictation-prompt-terms'

/** The recent-conversation context cleanup reads; the renderer already trims to about this. */
const MAX_CONVERSATION_LENGTH = 8000

/** The conversation where the words go, bounded; undefined when the renderer sent none. */
export function nkConversation(context: DictationContext | undefined): string | undefined {
  const conversation = context?.conversation
  return typeof conversation === 'string' && conversation
    ? conversation.slice(-MAX_CONVERSATION_LENGTH)
    : undefined
}

const repoTerms = (voice: VoiceSettings | undefined, context: DictationContext | undefined) =>
  dictationTermsFor(voice, { dictationTerms: context?.repoTerms, displayName: context?.repoName })

const asHints = (terms: readonly string[]): DictationTerm[] =>
  terms.map((term) => ({ term, hint: true as const }))

/** The speech engine's terms: the user's own first, then what is on screen, then what they tend to write. */
export async function nkStartTerms(
  voice: VoiceSettings | undefined,
  context: DictationContext | undefined
): Promise<DictationTerm[]> {
  const conversation = nkConversation(context)
  const terms = [
    ...repoTerms(voice, context),
    ...(conversation ? asHints(distinctiveTerms(conversation, 30)) : []),
    ...(await learnedDictationTerms(25).catch(() => []))
  ]
  rememberDictationPromptTerms(terms.map((t) => t.term))
  return terms
}

/** Cleanup's spelling list: the user's terms and the strongest learned ones. */
export async function nkCleanupTerms(
  voice: VoiceSettings | undefined,
  context: DictationContext | undefined
): Promise<DictationTerm[]> {
  return [...repoTerms(voice, context), ...(await learnedDictationTerms(60).catch(() => []))]
}
