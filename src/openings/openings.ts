/**
 * Opening names (ECO code + name) from the lichess-org/chess-openings dataset
 * (CC0), looked up by position, so transpositions are recognized.
 */
import { readFileSync } from 'node:fs'
import { normalizeFen } from '../chess/fen-core.js'
import { parseGame, type GameErrorCode } from '../chess/game.js'
import { parsePosition, type PositionErrorCode } from '../chess/position.js'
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

export interface OpeningFamily {
  /** The name before the first ":", e.g. "Sicilian Defense". */
  name: string
  first_eco: string
  last_eco: string
  /** Named positions in the dataset. */
  lines: number
  guide_url?: string
}

/** The dataset by family, in ECO order. */
export function openingFamilies(): OpeningFamily[] {
  const families = new Map<string, OpeningFamily>()
  for (const { eco, name } of table().values()) {
    const family = name.split(':')[0].trim()
    const known = families.get(family)
    if (!known) {
      const guide_url = guideUrlFor(family)
      families.set(family, { name: family, first_eco: eco, last_eco: eco, lines: 1, ...(guide_url ? { guide_url } : {}) })
      continue
    }
    known.lines++
    if (eco < known.first_eco) known.first_eco = eco
    if (eco > known.last_eco) known.last_eco = eco
  }
  return [...families.values()].sort((a, b) => a.first_eco.localeCompare(b.first_eco) || a.name.localeCompare(b.name))
}

/** Every named line filed under one ECO code. */
export function openingsByEco(eco: string): OpeningMatch[] {
  return [...table().values()].filter((entry) => entry.eco === eco).map(withGuide)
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
      /** Position after all the moves. */
      fen: string
    }
  | { ok: false; code: GameErrorCode; message: string }

/** The deepest named position among the positions after each move, like an opening explorer shows it. */
export function nameLine(fens: readonly string[]): { opening: OpeningMatch | null; matched_plies: number } {
  for (let i = fens.length - 1; i >= 0; i--) {
    const entry = table().get(epdKey(fens[i]))
    if (entry) return { opening: withGuide(entry), matched_plies: i + 1 }
  }
  return { opening: null, matched_plies: 0 }
}

/** Plays `moves` (SAN, UCI or a whole PGN) and names the deepest known position on the way. */
export function lookupMoves(moves: string): MovesLookup {
  const game = parseGame(moves)
  if (!game.ok) return game
  return { ok: true, ...nameLine(game.moves.map((m) => m.after)), total_plies: game.moves.length, fen: game.finalFen }
}
