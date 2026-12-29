import { describe, expect, it } from 'vitest'
import {
  classifyWinDrop,
  evalBarWhiteShare,
  formatScore,
  moverWinPercent,
  scoreForWhite,
  winPercent,
  winningChances,
} from '../../src/chess/eval.js'

describe('move classification', () => {
  it('uses win% from the mover point of view', () => {
    expect(moverWinPercent({ type: 'cp', cp: 0 }, 'w')).toBe(50)
    expect(moverWinPercent({ type: 'cp', cp: 300 }, 'b')).toBeCloseTo(100 - winPercent({ type: 'cp', cp: 300 }), 10)
    expect(moverWinPercent({ type: 'mate', moves: 2, winner: 'b' }, 'b')).toBe(100)
  })

  it('applies the 2 / 5 / 10 / 15 point thresholds', () => {
    expect(classifyWinDrop(0)).toBe('best')
    expect(classifyWinDrop(1.99)).toBe('best')
    expect(classifyWinDrop(2)).toBe('good')
    expect(classifyWinDrop(4.9)).toBe('good')
    expect(classifyWinDrop(5)).toBe('inaccuracy')
    expect(classifyWinDrop(10)).toBe('mistake')
    expect(classifyWinDrop(14.9)).toBe('mistake')
    expect(classifyWinDrop(15)).toBe('blunder')
    expect(classifyWinDrop(60)).toBe('blunder')
  })

  it('rates losing a pawn from equality as an inaccuracy', () => {
    const before = moverWinPercent({ type: 'cp', cp: 20 }, 'w')
    const after = moverWinPercent({ type: 'cp', cp: -80 }, 'w')
    expect(classifyWinDrop(before - after)).toBe('inaccuracy')
  })
})

describe('scoreForWhite', () => {
  it('flips centipawns when Black is to move', () => {
    expect(scoreForWhite({ type: 'cp', value: 31 }, 'w')).toEqual({ type: 'cp', cp: 31 })
    expect(scoreForWhite({ type: 'cp', value: 31 }, 'b')).toEqual({ type: 'cp', cp: -31 })
    expect(scoreForWhite({ type: 'cp', value: 0 }, 'b')).toEqual({ type: 'cp', cp: 0 })
    const zero = scoreForWhite({ type: 'cp', value: 0 }, 'b') as { cp: number }
    expect(Object.is(zero.cp, -0)).toBe(false)
  })

  it('gives mates a winner', () => {
    expect(scoreForWhite({ type: 'mate', value: 1 }, 'w')).toEqual({ type: 'mate', moves: 1, winner: 'w' })
    expect(scoreForWhite({ type: 'mate', value: 3 }, 'b')).toEqual({ type: 'mate', moves: 3, winner: 'b' })
    expect(scoreForWhite({ type: 'mate', value: -2 }, 'w')).toEqual({ type: 'mate', moves: 2, winner: 'b' })
    expect(scoreForWhite({ type: 'mate', value: -2 }, 'b')).toEqual({ type: 'mate', moves: 2, winner: 'w' })
  })

  it('treats mate 0 as the side to move being mated', () => {
    expect(scoreForWhite({ type: 'mate', value: 0 }, 'b')).toEqual({ type: 'mate', moves: 0, winner: 'w' })
    expect(scoreForWhite({ type: 'mate', value: 0 }, 'w')).toEqual({ type: 'mate', moves: 0, winner: 'b' })
  })
})

describe('eval bar', () => {
  it('is even at 0 and symmetric', () => {
    expect(evalBarWhiteShare({ type: 'cp', cp: 0 })).toBe(0.5)
    const plus = evalBarWhiteShare({ type: 'cp', cp: 150 })
    const minus = evalBarWhiteShare({ type: 'cp', cp: -150 })
    expect(plus + minus).toBeCloseTo(1, 10)
    expect(plus).toBeGreaterThan(0.5)
  })

  it('follows the Lichess win-probability curve and clamps at ±1000 cp', () => {
    // lila: 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1); +300 cp ≈ 75.1 %
    expect(evalBarWhiteShare({ type: 'cp', cp: 300 })).toBeCloseTo(0.7514, 3)
    expect(winningChances({ type: 'cp', cp: 5000 })).toBe(winningChances({ type: 'cp', cp: 1000 }))
    expect(winningChances({ type: 'cp', cp: 1000 })).toBeLessThan(1)
  })

  it('fills the bar for mates', () => {
    expect(evalBarWhiteShare({ type: 'mate', moves: 3, winner: 'w' })).toBe(1)
    expect(evalBarWhiteShare({ type: 'mate', moves: 3, winner: 'b' })).toBe(0)
  })
})

describe('formatScore', () => {
  it('formats centipawns with a sign', () => {
    expect(formatScore({ type: 'cp', cp: 31 })).toBe('+0.31')
    expect(formatScore({ type: 'cp', cp: -120 })).toBe('-1.20')
    expect(formatScore({ type: 'cp', cp: 0 })).toBe('0.00')
    expect(formatScore({ type: 'cp', cp: -0.4 })).toBe('0.00')
    expect(formatScore({ type: 'cp', cp: 34 }, 1)).toBe('+0.3')
  })

  it('formats mates as M3 / -M2 on request', () => {
    expect(formatScore({ type: 'mate', moves: 3, winner: 'w' }, 1, 'M')).toBe('M3')
    expect(formatScore({ type: 'mate', moves: 2, winner: 'b' }, 1, 'M')).toBe('-M2')
  })

  it('formats mates the Lichess way', () => {
    expect(formatScore({ type: 'mate', moves: 1, winner: 'w' })).toBe('#1')
    expect(formatScore({ type: 'mate', moves: 4, winner: 'b' })).toBe('#-4')
    expect(formatScore({ type: 'mate', moves: 0, winner: 'w' })).toBe('1-0')
    expect(formatScore({ type: 'mate', moves: 0, winner: 'b' })).toBe('0-1')
  })
})
