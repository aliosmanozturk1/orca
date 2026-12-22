// Distinctive words in a conversation, for a speech engine's context prompt: names, model names and
// versions, file and code terms, and capitalized (usually English or brand) words. Whisper reads only
// the last 224 tokens of its prompt, so callers keep these few and put the most important last.

const URL = /\bhttps?:\/\/\S+/giu
const HEXISH = /^(?:[0-9a-f]{8,}|[0-9a-f-]{20,})$/iu
// Tokens of letters joined by digits, dots, dashes, underscores or slashes (GPT-6.3-Astra, codex-work).
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}._/-]*[\p{L}\p{N}]|[\p{L}]{3,}/gu
const COMMON = new Set(
  [
    'the', 'this', 'that', 'these', 'those', 'and', 'but', 'for', 'with', 'you', 'your', 'are', 'was',
    'not', 'can', 'will', 'all', 'any', 'now', 'then', 'when', 'what', 'how', 'why', 'yes', 'run',
    'ran', 'read', 'done', 'next', 'show', 'details', 'lines', 'expand', 'ask', 'worked', 'searched',
    'viewed', 'image', 'tool', 'calls', 'esc', 'ctrl', 'shift', 'enter', 'warnings', 'shortcuts',
    'agents', 'bash', 'local', 'desktop', 'users', 'opened', 'context', 'compacted', 'interrupted', 'conversation'
  ].map((w) => w.toLowerCase())
)

function distinctive(token: string, sentenceStart: boolean): string | null {
  const word = token.replace(/^[./_-]+|[./_-]+$/gu, '')
  if (word.length < 3 || word.length > 40 || HEXISH.test(word)) {return null}
  // A path keeps its last part: the file or folder a speaker names.
  const last = word.includes('/') ? (word.split('/').findLast(Boolean) ?? '') : word
  if (last.length < 3 || COMMON.has(last.toLowerCase())) {return null}
  const joined = /[\d._-]/u.test(last) && /\p{L}/u.test(last)
  // An acronym (API, MCP) counts anywhere; a capitalized word only mid-sentence, where it is a name
  // and not just the first word of a sentence (Use, Never, Bir).
  const acronym = /^\p{Lu}{2,}\d*$/u.test(last)
  const capitalized =
    /^\p{Lu}/u.test(last) && /^[\x20-\x7e]+$/u.test(last) && (acronym || !sentenceStart)
  const camel = /\p{Ll}\p{Lu}/u.test(last)
  return joined || capitalized || camel ? last : null
}

/** Whether the word at `index` opens a sentence, a line or a list item. */
function startsSentence(text: string, index: number): boolean {
  let i = index - 1
  while (i >= 0 && /[\s"'“‘(«]/u.test(text[i]) && text[i] !== '\n') {
    i--
  }
  return i < 0 || /[\n.!?•*#>]/u.test(text[i])
}

/** Distinctive terms in `text`, the most recent and most repeated first. */
export function distinctiveTerms(text: string, limit: number): string[] {
  const score = new Map<string, number>()
  const clean = text.replace(URL, ' ')
  // Command-line flags (--max-time, -sSL) are not words anyone says.
  const tokens = [...clean.matchAll(TOKEN)]
    .filter((m) => clean[(m.index ?? 0) - 1] !== '-')
    .map((m) => ({ token: m[0], start: startsSentence(clean, m.index ?? 0) }))
  tokens.forEach(({ token, start }, index) => {
    const term = distinctive(token, start)
    if (!term) {return}
    // Later mentions weigh more: the end of the screen is what the speaker is talking about now.
    const weight = 1 + index / Math.max(1, tokens.length)
    score.set(term, (score.get(term) ?? 0) + weight)
  })
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term)
}
