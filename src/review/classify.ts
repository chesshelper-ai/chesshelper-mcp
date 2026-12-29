/**
 * Rates moves from engine evaluations, with the same rules as the game review
 * on chesshelper.ai: a class per move by the winning chances it lost (see
 * classifyWinDrop) and an accuracy per move and per side.
 *
 * Move accuracy is the formula Lichess publishes at
 * https://lichess.org/page/accuracy. A side's accuracy is the plain average of
 * its moves, so it is not the number Lichess or Chess.com would show.
 */
import { classifyWinDrop, moverWinPercent, type Color, type MoveQuality, type WhiteScore } from '../chess/eval.js'

/** Accuracy (0..100) of a move that took the mover from one win% to another. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const accuracy = 103.1668 * Math.exp(-0.04354 * (winBefore - winAfter)) - 3.1669
  return Math.max(0, Math.min(100, accuracy))
}

/** Mean of move accuracies; null for none. */
export function averageAccuracy(accuracies: readonly number[]): number | null {
  return accuracies.length ? accuracies.reduce((a, b) => a + b, 0) / accuracies.length : null
}

export interface MoveRating {
  quality: MoveQuality
  /** Percentage points of winning chances lost, never negative. */
  drop: number
  accuracy: number
}

/** The move lets the opponent force mate, which was not possible before. */
function allowsMate(before: WhiteScore, after: WhiteScore, mover: Color): boolean {
  const mated = (score: WhiteScore) => score.type === 'mate' && score.winner !== mover
  return mated(after) && !mated(before)
}

/**
 * Rates one move from the evaluations before and after it. The engine's own
 * move always counts as best: a difference there is only search noise.
 */
export function rateMove(input: {
  mover: Color
  before: WhiteScore
  after: WhiteScore
  playedUci?: string
  bestUci?: string | null
}): MoveRating {
  const { mover, before, after, playedUci, bestUci } = input
  if (bestUci && playedUci === bestUci) return { quality: 'best', drop: 0, accuracy: 100 }
  const winBefore = moverWinPercent(before, mover)
  const winAfter = moverWinPercent(after, mover)
  const drop = Math.max(0, winBefore - winAfter)
  const quality = classifyWinDrop(drop)
  // In a lost position walking into mate costs hardly any winning chances, but it is no good move.
  const tooKind = (quality === 'best' || quality === 'good') && allowsMate(before, after, mover)
  return { quality: tooKind ? 'inaccuracy' : quality, drop, accuracy: moveAccuracy(winBefore, winAfter) }
}
