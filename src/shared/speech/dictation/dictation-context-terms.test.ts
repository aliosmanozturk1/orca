import { describe, expect, it } from 'vitest'
import { distinctiveTerms } from './dictation-context-terms'

describe('distinctiveTerms', () => {
  it('keeps names, versions, file and code terms, and drops flags, ids and urls', () => {
    const terms = distinctiveTerms(
      'Ran curl -sSL --max-time 25 /tmp/ref.4DBvmHsi/knife0.jpg https://example.com/how-to ' +
        'CODEX_HOME=~/.codex-work codex resume 01a29915-1895-7921-bc4d-cbf48a11a2cc ' +
        'GPT-6.3-Astra xhigh, then render in Blender on the Mac mini with the Orca kicker.',
      30
    )
    expect(terms).toEqual(
      expect.arrayContaining(['GPT-6.3-Astra', 'codex-work', 'CODEX_HOME', 'Blender', 'Orca', 'knife0.jpg'])
    )
    for (const dropped of ['max-time', 'sSL', 'example.com', '01a29915-1895-7921-bc4d-cbf48a11a2cc', 'Ran']) {
      expect(terms).not.toContain(dropped)
    }
  })

  it('ranks later and repeated mentions first and honours the limit', () => {
    expect(distinctiveTerms('Alpha Beta Gamma Gamma', 2)).toEqual(['Gamma', 'Beta'])
  })

  it('drops capitalized words that only open a sentence, keeps acronyms', () => {
    const terms = distinctiveTerms('Never mind. Use the MCP tool.\nBir de şunu yap: Orca ile Blender aç.', 20)
    expect(terms).toEqual(expect.arrayContaining(['MCP', 'Orca', 'Blender']))
    for (const dropped of ['Never', 'Use', 'Bir']) {
      expect(terms).not.toContain(dropped)
    }
  })
})
