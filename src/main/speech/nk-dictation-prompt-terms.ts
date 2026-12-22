// Nerede Kaldım fork: the terms the latest dictation's engine was primed with. No electron import:
// the speech IPC module that records them is reached from the plain-Node backend entry.
let lastPromptTerms: readonly string[] = []

export function rememberDictationPromptTerms(terms: readonly string[]): void {
  lastPromptTerms = [...terms]
}

export function latestDictationPromptTerms(): readonly string[] {
  return lastPromptTerms
}
