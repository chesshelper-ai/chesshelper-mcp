import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE_SLUGS, guideSlugFor } from '../src/openings/guides.js'
import { lookupFen, lookupMoves, openingCount, parseOpenings } from '../src/openings/openings.js'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

describe('the openings file', () => {
  it('reads the same with Windows line endings, which Git can add on checkout', () => {
    const text = readFileSync(new URL('../data/openings.tsv', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const unix = parseOpenings(text)
    expect(unix.size).toBeGreaterThan(3000)
    expect(parseOpenings(text.replace(/\n/g, '\r\n'))).toEqual(unix)
  })
})

describe('lookup_opening by FEN', () => {
  it('loads the whole dataset', () => {
    expect(openingCount()).toBeGreaterThan(3000)
  })

  it('has no name for the starting position itself', () => {
    const r = lookupFen(START)
    expect(r.ok && r.opening).toBeNull()
  })

  it('names the Caro-Kann from its FEN, with the guide link', () => {
    const r = lookupFen('rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')
    expect(r.ok && r.opening).toEqual({
      eco: 'B10',
      name: 'Caro-Kann Defense',
      pgn: '1. e4 c6',
      guide_url: 'https://chesshelper.ai/openings/caro-kann',
    })
  })

  it('ignores move counters and an unusable en passant square', () => {
    // 1. e4 as many FEN writers emit it: "e3" with no black pawn able to capture.
    const r = lookupFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')
    expect(r.ok && r.opening).toMatchObject({ eco: 'B00', name: "King's Pawn Game" })
  })

  it('returns the validation code for a bad FEN', () => {
    expect(lookupFen('8/8/8/8/8/8/8/8 w - - 0 1')).toMatchObject({ ok: false, code: 'king_count' })
  })
})

describe('lookup_opening by moves', () => {
  it('names the Sicilian from SAN with move numbers', () => {
    const r = lookupMoves('1. e4 c5')
    expect(r).toMatchObject({
      ok: true,
      opening: { eco: 'B20', name: 'Sicilian Defense', guide_url: 'https://chesshelper.ai/openings/sicilian-defense' },
      matched_plies: 2,
      total_plies: 2,
    })
  })

  it('accepts UCI moves and finds the deepest named position', () => {
    const r = lookupMoves('e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6')
    expect(r.ok && r.opening).toMatchObject({ eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' })
  })

  it('keeps the last named position when the moves leave the book', () => {
    const r = lookupMoves('1. e4 c6 2. d4 d5 3. e5 Bf5 4. a3 a6 5. a4')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.opening?.name).toMatch(/^Caro-Kann Defense: Advance Variation/)
    expect(r.matched_plies).toBeLessThan(r.total_plies)
  })

  it('recognizes transpositions', () => {
    // The Queen's Gambit Declined reached via 1. c4.
    const r = lookupMoves('1. c4 e6 2. Nc3 d5 3. d4')
    expect(r.ok && r.opening?.name).toMatch(/^Queen's Gambit Declined/)
    expect(r.ok && r.opening?.guide_url).toBe('https://chesshelper.ai/openings/queens-gambit')
  })

  it('reports the first illegal move', () => {
    const r = lookupMoves('1. e4 e5 2. Ke3')
    expect(r).toMatchObject({ ok: false, code: 'illegal_move' })
    expect(!r.ok && r.message).toMatch(/Move 3 \("Ke3"/)
  })

  it('reads a whole PGN', () => {
    const r = lookupMoves('[White "Ann"]\n\n1.e4 {best by test} c5 2. Nf3 $1 d6 (2... Nc6 (2... e6)) 1-0')
    expect(r).toMatchObject({ ok: true, total_plies: 4, opening: { name: expect.stringContaining('Sicilian Defense') } })
  })
})

describe('chesshelper.ai guide links', () => {
  const names = readFileSync(new URL('../data/openings.tsv', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t')[1])

  it('links every one of the 24 guides from at least one opening', () => {
    expect(GUIDE_SLUGS).toHaveLength(24)
    const linked = new Set(names.map(guideSlugFor).filter(Boolean))
    expect([...linked].sort()).toEqual([...GUIDE_SLUGS].sort())
  })

  it('maps lookalike families correctly', () => {
    expect(guideSlugFor("King's Indian Attack")).toBeNull()
    expect(guideSlugFor('Zukertort Opening')).toBeNull()
    expect(guideSlugFor('Semi-Slav Defense: Meran Variation')).toBe('slav-defense')
    expect(guideSlugFor("Queen's Pawn Game: London System")).toBe('london-system')
    expect(guideSlugFor('Indian Defense: London System')).toBe('london-system')
    expect(guideSlugFor('Grünfeld Defense: Exchange Variation')).toBe('grunfeld-defense')
    expect(guideSlugFor('Neo-Grünfeld Defense')).toBeNull()
    expect(guideSlugFor("Queen's Gambit Accepted")).toBe('queens-gambit')
    expect(guideSlugFor("King's Gambit Declined")).toBe('kings-gambit')
    expect(guideSlugFor('Vienna Gambit, with Max Lange Defense')).toBe('vienna-game')
  })
})
