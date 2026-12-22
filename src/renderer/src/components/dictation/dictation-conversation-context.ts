import type { DictationInsertionTarget } from './dictation-insertion-target'

/** Enough recent conversation to resolve names and mixed-language words, small enough to keep cleanup fast. */
export const MAX_DICTATION_CONVERSATION_CHARS = 6000
const TERMINAL_LINES = 200

function tidy(text: string): string {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/u, ''))
  const kept: string[] = []
  for (const line of lines) {
    // Collapse runs of blank lines a TUI leaves between its blocks.
    if (!line && !kept.at(-1)) {continue}
    kept.push(line)
  }
  return kept.join('\n').trim().slice(-MAX_DICTATION_CONVERSATION_CHARS)
}

/** The last screenful of the terminal pane the words go to: the agent's own conversation in a TUI. */
function terminalText(target: Extract<DictationInsertionTarget, { kind: 'terminal' }>): string {
  const pane = window.__paneManagers
    ?.get(target.tabId)
    ?.getPanes()
    .find((candidate) => candidate.id === target.paneId)
  const buffer = pane?.terminal.buffer.active
  if (!buffer) {return ''}
  const end = buffer.length
  const lines: string[] = []
  for (let row = Math.max(0, end - TERMINAL_LINES); row < end; row++) {
    lines.push(buffer.getLine(row)?.translateToString(true) ?? '')
  }
  return lines.join('\n')
}

/** The visible chat around a composer: the nearest ancestor that holds more than the composer itself. */
function surroundingText(root: HTMLElement): string {
  const own = root.innerText.length
  for (let node = root.parentElement; node && node !== document.body; node = node.parentElement) {
    if (node.innerText.length - own > 400) {return node.innerText}
  }
  return ''
}

/**
 * The recent conversation where dictated words will land, so cleanup can tell what a misheard name or a
 * Turkish-English word was meant to be. Empty for plain fields and the browser.
 */
export function dictationConversationFor(target: DictationInsertionTarget | null): string {
  try {
    if (target?.kind === 'terminal') {return tidy(terminalText(target))}
    if (target?.kind === 'composer') {return tidy(surroundingText(target.root))}
  } catch {
    // Context is an aid: a pane torn down mid-read just means no context.
  }
  return ''
}
