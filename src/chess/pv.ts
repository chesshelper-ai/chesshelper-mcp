/**
 * Converting engine principal variations (UCI moves) to SAN for display.
 */
import { Chess } from 'chess.js'
import { isUciMove } from './uci.js'

export interface MoveInput {
  from: string
  to: string
  promotion?: 'q' | 'r' | 'b' | 'n'
}

/** "e7e8q" -> { from: "e7", to: "e8", promotion: "q" }; null for anything else. */
export function parseUciMove(uci: string): MoveInput | null {
  if (!isUciMove(uci)) return null
  const promotion = uci[4] as MoveInput['promotion'] | undefined
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), ...(promotion ? { promotion } : {}) }
}

/** Applies one UCI move to `chess`; returns its SAN or null if illegal (board unchanged). */
export function playUci(chess: Chess, uci: string): string | null {
  const move = parseUciMove(uci)
  if (!move) return null
  try {
    return chess.move(move).san
  } catch {
    return null
  }
}

/**
 * Converts a PV to SAN from `fen`. Stops at the first illegal or malformed
 * move (a truncated or stale PV) and reports it via `truncated`.
 */
export function pvToSan(fen: string, pv: string[], maxPlies = Infinity): { san: string[]; truncated: boolean } {
  let chess: Chess
  try {
    chess = new Chess(fen)
  } catch {
    return { san: [], truncated: pv.length > 0 }
  }
  const san: string[] = []
  for (const uci of pv) {
    if (san.length >= maxPlies) break
    const s = playUci(chess, uci)
    if (!s) return { san, truncated: true }
    san.push(s)
  }
  return { san, truncated: false }
}

/** SAN of a single UCI move in `fen`, or null if it is not legal there. */
export function uciToSan(fen: string, uci: string): string | null {
  return pvToSan(fen, [uci]).san[0] ?? null
}

/**
 * Numbers a SAN sequence that starts in `fen`:
 * "12. Nf3 Nc6 13. Bb5" or, with Black to move, "12... Nc6 13. Bb5".
 */
export function formatMoveSequence(fen: string, san: string[]): string {
  const fields = fen.trim().split(/\s+/)
  let moveNumber = Math.max(1, parseInt(fields[5] ?? '1', 10) || 1)
  let white = fields[1] !== 'b'
  const parts: string[] = []
  san.forEach((s, i) => {
    if (white) parts.push(`${moveNumber}. ${s}`)
    else parts.push(i === 0 ? `${moveNumber}... ${s}` : s)
    if (!white) moveNumber++
    white = !white
  })
  return parts.join(' ')
}
