import { afterAll, describe, expect, it } from 'vitest'
import { parseGame } from '../src/chess/game.js'
import { engineSpecFromEnv, UciEngine } from '../src/engine/uci-engine.js'
import { averageAccuracy, moveAccuracy, rateMove } from '../src/review/classify.js'
import { reviewGame, searchPosition } from '../src/review/review.js'

const engine = new UciEngine(engineSpecFromEnv())
afterAll(() => engine.kill())

/** Morphy against the Duke of Brunswick and Count Isouard, Paris 1858. */
const OPERA = `[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`

const review = async (text: string, options: Parameters<typeof reviewGame>[1] = {}) => {
  const game = parseGame(text)
  if (!game.ok) throw new Error(game.message)
  return reviewGame(game, { maxSeconds: 15, ...options }, engine)
}
const cp = (n: number) => ({ type: 'cp', cp: n }) as const

describe('rating one move', () => {
  it('uses the accuracy formula Lichess publishes', () => {
    expect(moveAccuracy(50, 60)).toBe(100)
    expect(moveAccuracy(60, 50)).toBeCloseTo(63.58, 1)
    expect(moveAccuracy(100, 0)).toBe(0)
    expect(averageAccuracy([100, 50])).toBe(75)
    expect(averageAccuracy([])).toBeNull()
  })

  it('goes by lost winning chances, for both sides', () => {
    expect(rateMove({ mover: 'w', before: cp(0), after: cp(-10) }).quality).toBe('best')
    expect(rateMove({ mover: 'w', before: cp(0), after: cp(-300) }).quality).toBe('blunder')
    expect(rateMove({ mover: 'b', before: cp(0), after: cp(300) }).quality).toBe('blunder')
    expect(rateMove({ mover: 'b', before: cp(0), after: cp(-300) }).quality).toBe('best')
  })

  it('never blames the engine\'s own choice', () => {
    expect(rateMove({ mover: 'w', before: cp(0), after: cp(-300), playedUci: 'e2e4', bestUci: 'e2e4' })).toMatchObject({ quality: 'best', accuracy: 100, drop: 0 })
  })

  it('counts walking into a forced mate as at least an inaccuracy, even in a lost position', () => {
    const after = { type: 'mate', moves: 2, winner: 'b' } as const
    expect(rateMove({ mover: 'w', before: cp(-950), after }).quality).toBe('inaccuracy')
  })
})

describe('reviewing a game', () => {
  it('finds the move that lost at once, and the better one', async () => {
    const r = await review('1. f3 e5 2. g4 Qh4#')
    const last = r.key_moments.at(-1)!
    expect(last).toMatchObject({ move: '2. g4', ply: 3, side: 'white', quality: 'blunder' })
    expect(last.evaluation_after).toMatchObject({ mate: -1 })
    expect(last.best_move.san).not.toBe('g4')
    expect(last.best_line).toMatch(/^2\. /)
    expect(r.biggest_mistake).toBe('2. g4')
    expect(r.evaluations.at(-1)).toBe('0-1')
    expect(r.evaluations).toHaveLength(4)
    expect(r.black.accuracy).toBeGreaterThan(r.white.accuracy!)
  })

  it('reviews a whole famous game: Morphy plays better, the opening is named', async () => {
    const r = await review(OPERA)
    expect(r.players).toEqual({ white: 'Paul Morphy', black: 'Duke Karl / Count Isouard' })
    expect(r.result).toBe('1-0')
    expect(r.opening).toMatchObject({ eco: 'C41', name: expect.stringContaining('Philidor') })
    expect(r.white.moves).toBe(17)
    expect(r.black.moves).toBe(16)
    // Which of two neighbouring labels a close call gets depends on how fast the computer is, so
    // this checks what holds at any speed: who played better, and the moves that lost the game.
    expect(r.white.accuracy!).toBeGreaterThan(r.black.accuracy! + 5)
    expect(r.white.blunders).toBe(0)
    expect(r.black.inaccuracies + r.black.mistakes + r.black.blunders).toBeGreaterThanOrEqual(3)
    expect(r.key_moments.map((k) => k.move)).toEqual(expect.arrayContaining(['6... Nf6', '9... b5']))
    expect(r.key_moments.map((k) => k.ply)).toEqual([...r.key_moments.map((k) => k.ply)].sort((a, b) => a - b))
    expect(r.seconds).toBeLessThan(17)
  })

  it('shows only one player\'s moments, and as many as asked', async () => {
    const r = await review(OPERA, { player: 'black', maxKeyMoments: 2, maxSeconds: 6 })
    expect(r.key_moments).toHaveLength(2)
    expect(r.key_moments.every((k) => k.side === 'black')).toBe(true)
    // The counts still cover both players
    expect(r.white.moves).toBe(17)
  })

  it('keeps to its time budget and reports progress', async () => {
    const seen: Array<[number, number]> = []
    const started = Date.now()
    const r = await review(OPERA, { maxSeconds: 5, onProgress: (done, total) => void seen.push([done, total]) })
    expect(Date.now() - started).toBeLessThan(8000)
    expect(seen.at(-1)).toEqual([34, 34])
    expect(seen.map(([d]) => d)).toEqual([...seen.map(([d]) => d)].sort((a, b) => a - b))
    expect(r.lowest_depth).toBeGreaterThanOrEqual(6)
  })

  it('scores a draw by repetition as a draw', async () => {
    const r = await review('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8', { maxSeconds: 5 })
    expect(r.ending).toBe('threefold_repetition')
    expect(r.evaluations.at(-1)).toBe('0.00')
  })

  it('says so when a game has no result yet', async () => {
    const r = await review('1. e4 e5', { maxSeconds: 5 })
    expect(r.notes.join(' ')).toMatch(/no result.*only finished games/i)
    expect((await review('1. e4 e5 1-0', { maxSeconds: 5 })).notes).toEqual([])
  })
})

describe('searching with the moves before a position', () => {
  it('starts after the last move that cannot be taken back', () => {
    const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Ng1')
    if (!game.ok) throw new Error()
    expect(searchPosition(game, 5)).toEqual({ fen: game.moves[1].after, moves: ['g1f3', 'b8c6', 'f3g1'] })
    expect(searchPosition(game, 0)).toEqual({ fen: game.startFen, moves: [] })
  })
})
