import { describe, expect, it } from 'vitest'
import { formatMoveSequence, parseUciMove, pvToSan, uciToSan } from '../../src/chess/pv.js'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

describe('parseUciMove', () => {
  it('parses plain moves and promotions', () => {
    expect(parseUciMove('e2e4')).toEqual({ from: 'e2', to: 'e4' })
    expect(parseUciMove('a7a8n')).toEqual({ from: 'a7', to: 'a8', promotion: 'n' })
    expect(parseUciMove('e2e9')).toBeNull()
    expect(parseUciMove('(none)')).toBeNull()
  })
})

describe('pvToSan', () => {
  it('converts the start-position PV from the SF19 transcript', () => {
    expect(pvToSan(START, ['e2e4', 'e7e6', 'd2d4', 'd7d5', 'b1c3', 'f8e7']).san).toEqual([
      'e4', 'e6', 'd4', 'd5', 'Nc3', 'Be7',
    ])
  })

  it('handles castling both ways (UCI king moves e1g1 / e8c8)', () => {
    const fen = 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 6 8'
    expect(pvToSan(fen, ['e1g1', 'e8c8']).san).toEqual(['O-O', 'O-O-O'])
    expect(pvToSan(fen, ['e1c1']).san).toEqual(['O-O-O'])
  })

  it('handles promotion with check and under-promotion', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1'
    expect(pvToSan(fen, ['a7a8q']).san).toEqual(['a8=Q'])
    expect(pvToSan(fen, ['a7a8n']).san).toEqual(['a8=N'])
    expect(pvToSan('7k/P7/8/8/8/8/8/K7 w - - 0 1', ['a7a8q']).san).toEqual(['a8=Q+'])
  })

  it('handles en passant', () => {
    const fen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3'
    expect(pvToSan(fen, ['e5f6']).san).toEqual(['exf6'])
  })

  it('marks mate', () => {
    expect(pvToSan('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', ['d1d8']).san).toEqual(['Rd8#'])
  })

  it('truncates at the first illegal move', () => {
    const r = pvToSan(START, ['e2e4', 'e7e5', 'e4e5', 'g1f3'])
    expect(r).toEqual({ san: ['e4', 'e5'], truncated: true })
  })

  it('truncates at malformed moves and respects maxPlies', () => {
    expect(pvToSan(START, ['e2e4', 'zz'])).toEqual({ san: ['e4'], truncated: true })
    expect(pvToSan(START, ['e2e4', 'e7e5', 'g1f3'], 2)).toEqual({ san: ['e4', 'e5'], truncated: false })
  })

  it('returns nothing for a bad FEN', () => {
    expect(pvToSan('not a fen', ['e2e4'])).toEqual({ san: [], truncated: true })
  })
})

describe('uciToSan', () => {
  it('returns SAN or null', () => {
    expect(uciToSan(START, 'g1f3')).toBe('Nf3')
    expect(uciToSan(START, 'g1g3')).toBeNull()
  })
})

describe('formatMoveSequence', () => {
  it('numbers from White', () => {
    expect(formatMoveSequence(START, ['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3')
  })

  it('numbers from Black with an ellipsis', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 12'
    expect(formatMoveSequence(fen, ['c5', 'Nf3', 'd6'])).toBe('12... c5 13. Nf3 d6')
  })
})
