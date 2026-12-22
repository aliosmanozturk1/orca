import { dictationConversationFor } from './dictation-conversation-context'
import type { DictationInsertionTarget } from './dictation-insertion-target'
import { useAppStore } from '@/store'
import { selectRepoByIdForActiveWorkspace } from '@/store/repos/active-workspace-repository'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import type { DictationContext } from '../../../../shared/speech/speech-types'

/** The worktree a dictation starts in, with its repo's terms for an engine running in this app. */
export function captureDictationContext(target: DictationInsertionTarget | null = null): DictationContext {
  const conversation = dictationConversationFor(target)
  const withConversation = conversation ? { conversation } : {}
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return withConversation
  }
  const repo = selectRepoByIdForActiveWorkspace(state, getRepoIdFromWorktreeId(worktreeId))
  return {
    ...withConversation,
    worktreeId,
    ...(repo?.dictationTerms ? { repoTerms: repo.dictationTerms } : {}),
    ...(repo ? { repoName: repo.displayName } : {})
  }
}
