/**
 * Opening names (ECO code + name) from the lichess-org/chess-openings dataset
 * (CC0), looked up by position, so transpositions are recognized.
 */
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { normalizeFen } from '../chess/fen-core.js'
import { parsePosition, type PositionErrorCode } from '../chess/position.js'
import { parseUciMove } from '../chess/pv.js'
import { guideUrlFor } from './guides.js'

const DATA_URL = new URL('../../data/openings.tsv', import.meta.url)

export const OPENINGS_SOURCE = 'lichess-org/chess-openings (CC0 1.0)'

export interface OpeningEntry {
  eco: string
  name: string
  /** The dataset's move order for this position, e.g. "1. e4 c5". */
  pgn: string
}

export interface OpeningMatch extends OpeningEntry {
  /** https://chesshelper.ai/openings/<slug> when a guide covers this opening. */
  guide_url?: string
}

let byEpd: Map<string, OpeningEntry> | null = null

/** Reads the dataset's text (tab-separated, first line is the header) by position. */
export function parseOpenings(text: string): Map<string, OpeningEntry> {
  const map = new Map<string, OpeningEntry>()
  const [, ...lines] = text.trim().split(/\r?\n/)
  for (const line of lines) {
    const [eco, name, pgn, epd] = line.split('\t')
    map.set(epd, { eco, name, pgn })
  }
  return map
}

function table(): Map<string, OpeningEntry> {
  return (byEpd ??= parseOpenings(readFileSync(DATA_URL, 'utf8')))
}

/** Number of positions in the dataset. */
export function openingCount(): number {
  return table().size
}

/** First four FEN fields after normalization: the dataset's key. */
export function epdKey(fen: string): string {
  return normalizeFen(fen).split(' ').slice(0, 4).join(' ')
}

function withGuide(entry: OpeningEntry): OpeningMatch {
  const guide_url = guideUrlFor(entry.name)
  return guide_url ? { ...entry, guide_url } : { ...entry }
}

export type FenLookup =
  | { ok: true; fen: string; opening: OpeningMatch | null }
  | { ok: false; code: PositionErrorCode; message: string }

/** The opening whose position is exactly `fen` (move counters are ignored). */
export function lookupFen(input: string): FenLookup {
  const position = parsePosition(input)
  if (!position.ok) return position
  const entry = table().get(epdKey(position.fen))
  return { ok: true, fen: position.fen, opening: entry ? withGuide(entry) : null }
}

export type MovesLookup =
  | {
      ok: true
      /** The deepest named position along the moves, or null if even the first move is unnamed. */
      opening: OpeningMatch | null
      /** How many plies of the input led to `opening`. */
      matched_plies: number
      total_plies: number
      /** The input moves in SAN. */
      san: string[]
      /** Position after all the moves. */
      fen: string
    }
  | { ok: false; code: 'illegal_move' | 'too_many_moves'; message: string }

const MAX_PLIES = 400

/**
 * Splits move text into move tokens. Accepts SAN or UCI, with or without move
 * numbers, comments, NAGs and a result: "1. e4 c5 2. Nf3", "e2e4 c7c5", ["e4", "c5"].
 */
export function tokenizeMoves(moves: string | string[]): string[] {
  const text = Array.isArray(moves) ? moves.join(' ') : moves
  return text
    .replace(/\{[^}]*\}/g, ' ') // comments
    .replace(/\([^)]*\)/g, ' ') // simple variations
    .replace(/\$\d+/g, ' ') // NAGs
    .replace(/\d+\.(\.\.)?/g, ' ') // move numbers: "1." and "1..."
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\.+$/.test(t))
}

/**
 * Plays `moves` from the starting position and names the deepest position on
 * the way that the dataset knows (like an opening explorer does).
 */
export function lookupMoves(moves: string | string[]): MovesLookup {
  const tokens = tokenizeMoves(moves)
  if (tokens.length > MAX_PLIES) {
    return { ok: false, code: 'too_many_moves', message: `At most ${MAX_PLIES} plies are accepted, got ${tokens.length}` }
  }
  const chess = new Chess()
  const san: string[] = []
  let best: OpeningEntry | null = null
  let matched = 0
  for (const [i, token] of tokens.entries()) {
    let played: string | null = null
    try {
      played = chess.move(token).san
    } catch {
      const uci = parseUciMove(token)
      if (uci) {
        try {
          played = chess.move(uci).san
        } catch {
          played = null
        }
      }
    }
    if (!played) {
      const moveNo = Math.floor(i / 2) + 1
      return {
        ok: false,
        code: 'illegal_move',
        message: `Move ${i + 1} ("${token}", move ${moveNo}${i % 2 ? ' for Black' : ' for White'}) is not legal after: ${san.join(' ') || 'the starting position'}`,
      }
    }
    san.push(played)
    const entry = table().get(epdKey(chess.fen()))
    if (entry) {
      best = entry
      matched = i + 1
    }
  }
  return {
    ok: true,
    opening: best ? withGuide(best) : null,
    matched_plies: matched,
    total_plies: tokens.length,
    san,
    fen: chess.fen(),
  }
}
