/**
 * Evaluation helpers: point of view, eval-bar sizing and display formatting.
 * Pure and browser-safe.
 */
import type { UciScore } from './uci.js'

export type Color = 'w' | 'b'

/** A score from White's point of view. */
export type WhiteScore =
  | { type: 'cp'; cp: number }
  /** `moves` is the number of moves to mate; 0 means the position is already mate. */
  | { type: 'mate'; moves: number; winner: Color }

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')

/** Converts a UCI score (side to move's view) to White's view. */
export function scoreForWhite(score: UciScore, sideToMove: Color): WhiteScore {
  if (score.type === 'cp') {
    // `+ 0` turns -0 into 0.
    return { type: 'cp', cp: (sideToMove === 'w' ? score.value : -score.value) + 0 }
  }
  // mate N > 0: the side to move mates; N < 0 or N == 0: it gets mated.
  const winner = score.value > 0 ? sideToMove : other(sideToMove)
  return { type: 'mate', moves: Math.abs(score.value), winner }
}

/**
 * Winning chances in [-1, 1] for White, using Lichess's formula
 * (lila `WinPercent`: 2 / (1 + e^(-0.00368208 * cp)) - 1, cp clamped to ±1000).
 */
export function winningChances(score: WhiteScore): number {
  if (score.type === 'mate') return score.winner === 'w' ? 1 : -1
  const cp = Math.max(-1000, Math.min(1000, score.cp))
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1
}

/** White's share of the eval bar, 0..1. */
export function evalBarWhiteShare(score: WhiteScore): number {
  return 0.5 + winningChances(score) / 2
}

/** White's winning chances in percent, 0..100 (Lichess win%). */
export function winPercent(score: WhiteScore): number {
  return 50 + 50 * winningChances(score)
}

/** Winning chances in percent for `mover`. */
export function moverWinPercent(score: WhiteScore, mover: Color): number {
  const white = winPercent(score)
  return mover === 'w' ? white : 100 - white
}

export type MoveQuality = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

/**
 * Classifies a move by how much it lowered the mover's win% (percentage
 * points): < 2 best, < 5 good, < 10 inaccuracy, < 15 mistake, else blunder.
 */
export function classifyWinDrop(dropPp: number): MoveQuality {
  if (dropPp < 2) return 'best'
  if (dropPp < 5) return 'good'
  if (dropPp < 10) return 'inaccuracy'
  if (dropPp < 15) return 'mistake'
  return 'blunder'
}

/**
 * "+0.31", "-1.20", "0.00", "#3" (White mates in 3), "#-2" (Black mates in 2).
 * With `mate: 'M'` mates read "M3" / "-M2". An already-mated position shows
 * "1-0" or "0-1".
 */
export function formatScore(score: WhiteScore, decimals = 2, mate: '#' | 'M' = '#'): string {
  if (score.type === 'mate') {
    if (score.moves === 0) return score.winner === 'w' ? '1-0' : '0-1'
    if (mate === 'M') return score.winner === 'w' ? `M${score.moves}` : `-M${score.moves}`
    return score.winner === 'w' ? `#${score.moves}` : `#-${score.moves}`
  }
  const pawns = score.cp / 100
  const text = Math.abs(pawns).toFixed(decimals)
  if (Number(text) === 0) return (0).toFixed(decimals)
  return `${pawns > 0 ? '+' : '-'}${text}`
}
