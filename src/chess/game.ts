/**
 * Reads a game as people paste it: PGN from Lichess or Chess.com (headers,
 * clocks, comments, variations, signs), or just the moves in SAN or UCI. Only
 * the main line of the first game is kept.
 */
import { Chess, type Move } from 'chess.js'
import { STARTING_FEN } from './fen-core.js'
import type { Color } from './eval.js'
import { parsePosition, type PositionErrorCode } from './position.js'
import { parseUciMove } from './pv.js'

/** Most half-moves in one game. */
export const MAX_GAME_PLIES = 600

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*'

/** How the game ended on the board; null when it did not (resignation, time, unfinished). */
export type Ending = 'checkmate' | 'stalemate' | 'insufficient_material' | 'threefold_repetition' | 'fifty_moves'

export interface GameMove {
  san: string
  uci: string
  color: Color
  /** "12. Nf3" or "12... Nc6". */
  label: string
  /** FEN before and after the move. */
  before: string
  after: string
}

export interface Game {
  headers: Record<string, string>
  result: GameResult
  startFen: string
  moves: GameMove[]
  finalFen: string
  ending: Ending | null
  /** What was changed or left out while reading. */
  notes: string[]
}

export type GameErrorCode = PositionErrorCode | 'no_moves' | 'illegal_move' | 'too_many_moves' | 'unsupported_variant'

export type ParsedGame = ({ ok: true } & Game) | { ok: false; code: GameErrorCode; message: string }

// ─── Text to moves ──────────────────────────────────────────────────

/** Unescaped quotes inside a value are common, so it ends at the last quote before the bracket. */
const HEADER = /\[\s*([^\s"\]]+)\s+"([^\r\n]*?)"\s*\]/y
const WORD = /[^\s{}()[\];$!?]+/y

const RESULTS: Record<string, GameResult> = {
  '1-0': '1-0', '0-1': '0-1', '1/2-1/2': '1/2-1/2', '½-½': '1/2-1/2', '1/2': '1/2-1/2', '*': '*',
}
/** Evaluation signs written as text, not moves. */
const SIGNS = new Set(['=', '∞', '⩲', '+=', '⩱', '=+', '±', '∓', '+-', '-+', '□'])
const FIGURINES: Record<string, string> = {
  '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': '', '♟': '',
}
const STANDARD_VARIANTS = new Set(['', 'standard', 'chess', 'normal', 'fromposition'])

/** Puts a move as people type it into the form chess.js reads. */
function cleanMove(word: string): string {
  const move = word
    .replace(/[♔-♟]/g, (c) => FIGURINES[c])
    .replace(/e\.?p\.?$/, '')
    .replace(/[+#]+$/, '')
  if (/^[0o]-[0o](-[0o])?$/i.test(move)) return move.replace(/[0o]/g, 'O')
  return move.replace(/^((?:[a-h]x?)?[a-h][18])=?([qrbn])$/i, (_, to: string, piece: string) => `${to}=${piece.toUpperCase()}`)
}

const looksLikeMove = (word: string): boolean =>
  parseUciMove(word) !== null || /^([KQRBN]?[a-h]?[1-8]?[x-]?[a-h][1-8](=[QRBN])?|O-O(-O)?)$/.test(cleanMove(word))

interface GameText {
  headers: Record<string, string>
  words: string[]
  result: GameResult | null
  /** Games in the whole text; only the first is read. */
  games: number
  /** A comment or variation that never closes hid the rest of the text. */
  unclosed: boolean
}

function readText(text: string): GameText {
  const headers: Record<string, string> = {}
  const words: string[] = []
  let result: GameResult | null = null
  let games = 1
  let unclosed = false
  let depth = 0
  /** State of the game being read: after its result, only another game can follow. */
  let hasMoves = false
  let ended = false
  let seen = new Set<string>()
  const nextGame = () => {
    games++
    hasMoves = ended = false
    seen = new Set()
    depth = 0
  }

  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '{') {
      const close = text.indexOf('}', i)
      if (close < 0) unclosed = true
      i = close < 0 ? text.length : close + 1
    } else if (ch === ';' || (ch === '%' && (i === 0 || /[\r\n]/.test(text[i - 1])))) {
      const end = text.slice(i).search(/[\r\n]/)
      i = end < 0 ? text.length : i + end
    } else if (ch === '[') {
      HEADER.lastIndex = i
      const m = HEADER.exec(text)
      i += m ? m[0].length : 1
      if (m && depth === 0) {
        if (hasMoves || ended || seen.has(m[1])) nextGame()
        seen.add(m[1])
        if (games === 1) headers[m[1]] = m[2].replace(/\\(["\\])/g, '$1')
      }
    } else if (ch === '(' || ch === ')') {
      depth = Math.max(0, depth + (ch === '(' ? 1 : -1))
      i++
    } else if (ch === '$') {
      i += /^\$\d*/.exec(text.slice(i, i + 8))![0].length
    } else {
      WORD.lastIndex = i
      const m = WORD.exec(text)
      i += m ? m[0].length : 1
      if (!m || depth > 0) continue
      const word = m[0].replace(/[–—−]/g, '-').replace(/^\d+\.+(?=.)/, '')
      if (/^(\d*\.*|e\.?p\.?)$/.test(word) || SIGNS.has(word)) continue
      if (RESULTS[word]) {
        if (games === 1 && !ended) result = RESULTS[word]
        ended = true
        continue
      }
      if (ended) {
        // A link or page footer after the game is not another game.
        if (!looksLikeMove(word)) continue
        nextGame()
      }
      hasMoves = true
      if (games === 1) words.push(word)
    }
  }
  if (depth > 0 && games === 1) unclosed = true
  return { headers, words, result, games, unclosed }
}

/** Plays one move given in SAN or UCI; null if it is not legal (board unchanged). */
function playMove(chess: Chess, word: string): Move | null {
  const uci = parseUciMove(word)
  const san = cleanMove(word)
  // chess.js reads "--" as a null move, which is not a move of a game.
  for (const move of [uci, san.includes('--') ? null : san]) {
    if (!move) continue
    try {
      return chess.move(move)
    } catch {
      // Not legal in this form.
    }
  }
  return null
}

function endingOf(chess: Chess): Ending | null {
  if (chess.isCheckmate()) return 'checkmate'
  if (chess.isStalemate()) return 'stalemate'
  if (chess.isInsufficientMaterial()) return 'insufficient_material'
  if (chess.isThreefoldRepetition()) return 'threefold_repetition'
  return chess.isDrawByFiftyMoves() ? 'fifty_moves' : null
}

/** Reads a game. It starts from the text's FEN header, else from `fen`, else from the normal start. */
export function parseGame(input: string, fen?: string): ParsedGame {
  const text = readText(input)
  const { headers, words } = text
  const notes: string[] = []

  const variant = headers.Variant ?? ''
  if (!STANDARD_VARIANTS.has(variant.toLowerCase().replace(/[\s_-]/g, ''))) {
    return { ok: false, code: 'unsupported_variant', message: `Only standard chess is supported, this game is "${variant}".` }
  }

  let startFen = STARTING_FEN
  const header = headers.FEN?.trim()
  const given = header || fen?.trim()
  if (given) {
    const position = parsePosition(given)
    if (!position.ok) {
      return { ok: false, code: position.code, message: `${header ? "The game's FEN header" : 'The starting FEN'} is invalid: ${position.message}` }
    }
    startFen = position.fen
    notes.push(...position.notes)
  }
  if (header && fen?.trim() && parsedFen(fen) !== startFen) {
    notes.push('The game has its own FEN header, so the starting position given separately was ignored.')
  }

  if (words.length === 0) return { ok: false, code: 'no_moves', message: 'There are no moves in this text.' }
  if (words.length > MAX_GAME_PLIES) {
    return { ok: false, code: 'too_many_moves', message: `At most ${MAX_GAME_PLIES} half-moves are accepted, got ${words.length}.` }
  }

  const chess = new Chess(startFen)
  const moves: GameMove[] = []
  for (const [i, word] of words.entries()) {
    const before = chess.fen()
    const [, side, , , , number] = before.split(' ')
    const move = playMove(chess, word)
    if (!move) {
      const legal = chess.moves()
      return {
        ok: false,
        code: 'illegal_move',
        message:
          `Move ${i + 1} ("${word.slice(0, 40)}", move ${number} for ${side === 'w' ? 'White' : 'Black'}) is not legal after: ` +
          `${moves.map((m) => m.san).join(' ') || 'the starting position'}. ` +
          (legal.length ? `Legal moves there: ${legal.join(' ')}` : 'The game is already over there.'),
      }
    }
    moves.push({
      san: move.san,
      uci: move.lan,
      color: move.color,
      label: `${number}${side === 'w' ? '.' : '...'} ${move.san}`,
      before,
      after: move.after,
    })
  }

  if (text.games > 1) notes.push(`The text has ${text.games} games; only the first was read.`)
  if (text.unclosed) notes.push('A comment or variation is never closed, so any moves after it were left out.')
  return {
    ok: true,
    headers,
    result: text.result ?? RESULTS[headers.Result ?? ''] ?? '*',
    startFen,
    moves,
    finalFen: chess.fen(),
    ending: endingOf(chess),
    notes,
  }
}

function parsedFen(fen: string): string | null {
  const position = parsePosition(fen)
  return position.ok ? position.fen : null
}
