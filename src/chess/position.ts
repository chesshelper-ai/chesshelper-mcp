/**
 * Turns user-supplied FEN text into a validated, engine-safe position.
 */
import { Chess } from 'chess.js'
import { normalizeFen, validateFEN, type FenErrorCode } from './fen-core.js'

export type PositionErrorCode = FenErrorCode | 'fen_rejected'

export type ParsedPosition =
  | {
      ok: true
      /** Normalized FEN: single spaces, impossible castling rights and unusable en passant squares removed. */
      fen: string
      chess: Chess
      /** What was changed on the way from the input to `fen`. */
      notes: string[]
    }
  | { ok: false; code: PositionErrorCode; message: string }

/**
 * Validates and normalizes a FEN. A 4-field FEN (EPD style, no move counters)
 * gets "0 1" appended. Normalization follows Stockfish 19: castling rights
 * whose king or rook has left its square and en passant squares that no pawn
 * can use are dropped.
 */
export function parsePosition(input: string): ParsedPosition {
  const notes: string[] = []
  let fen = input.trim().split(/\s+/).join(' ')
  if (fen.split(' ').length === 4) {
    fen += ' 0 1'
    notes.push('Added the missing halfmove clock and fullmove number ("0 1").')
  }

  const validation = validateFEN(fen)
  if (!validation.valid) {
    return { ok: false, code: validation.code ?? 'fen_fields', message: validation.error ?? 'Invalid FEN' }
  }

  const normalized = normalizeFen(fen)
  const [, , castlingIn, epIn] = fen.split(' ')
  const [, , castlingOut, epOut] = normalized.split(' ')
  if (castlingIn !== castlingOut) {
    notes.push(
      `Castling rights "${castlingIn}" became "${castlingOut}": a king or rook is not on its starting square.`
    )
  }
  if (epIn !== epOut) {
    notes.push(`En passant square "${epIn}" was cleared: no pawn can capture en passant.`)
  }

  let chess: Chess
  try {
    chess = new Chess(normalized)
  } catch (err) {
    return {
      ok: false,
      code: 'fen_rejected',
      message: `Position rejected by the move generator: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
  return { ok: true, fen: normalized, chess, notes }
}

export type Side = 'white' | 'black'

export function sideToMove(fen: string): Side {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white'
}
