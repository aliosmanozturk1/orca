import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  buildDictationCleanupPrompt,
  sanitizeDictationCleanupOutput
} from '../../../shared/speech/dictation/dictation-cleanup'
import type { DictationTerm } from '../../../shared/speech/dictation/dictation-dictionary'
import { renderSourceControlActionCommandTemplate } from '../../../shared/source-control/ai/recipes/source-control-ai-actions'
import type { ResolvedSourceControlAiGenerationParams } from '../../../shared/source-control/ai/source-control-ai-operation-resolution'
import type { VoiceSettings } from '../../../shared/speech/speech-types'
import {
  textGenerationFailure,
  textGenerationFailureCodeFields,
  type TextGenerationFailureFields
} from '../../../shared/text-generation/text-generation-failure-copy'
import { runGenerationRequest } from '../agent-generation-request'
import { spawnSourceControlAgent } from '../execution/source-control-agent-launch'
import type { CommitMessageGenerationTarget } from '../source-control-text-generation-types'

export type GenerateDictationCleanupResult =
  | { success: true; text: string; agentLabel?: string }
  | ({ success: false; canceled?: boolean } & TextGenerationFailureFields)

export async function generateDictationCleanup(input: {
  text: string
  voice: VoiceSettings | undefined
  terms: readonly DictationTerm[]
  conversation?: string
  params: ResolvedSourceControlAiGenerationParams
  target: CommitMessageGenerationTarget
}): Promise<GenerateDictationCleanupResult> {
  const basePrompt = buildDictationCleanupPrompt(input)
  const result = await runGenerationRequest({
    params: input.params,
    prompt: renderSourceControlActionCommandTemplate(
      input.params.commandInputTemplate ?? '{basePrompt}',
      { basePrompt }
    ),
    target: input.target,
    operation: 'dictation-cleanup',
    spawnAgent: spawnSourceControlAgent
  })
  if (!result.success) {
    return {
      success: false,
      error: result.error,
      canceled: result.canceled,
      ...textGenerationFailureCodeFields(result)
    }
  }
  const text = sanitizeDictationCleanupOutput(result.rawOutput)
  // Nerede Kaldım fork: the last cleanup's prompt and reply, to tune it. Local only; not for upstream.
  void writeFile(
    join(homedir(), 'Library', 'Logs', 'orca-nk-dictation-last.json'),
    JSON.stringify({ at: new Date().toISOString(), prompt: basePrompt, reply: result.rawOutput }, null, 1),
    { mode: 0o600 }
  ).catch(() => {})
  return text
    ? { success: true, text, agentLabel: result.agentLabel }
    : {
        success: false,
        ...textGenerationFailure('dictationReturnedNoText', {
          agent: result.agentLabel ?? input.params.agentId
        })
      }
}
