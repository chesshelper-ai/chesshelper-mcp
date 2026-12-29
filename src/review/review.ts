/**
 * review_game: searches every position of a game and finds the moves that cost
 * the most, the way the game review on chesshelper.ai does.
 *
 * Positions are searched in game order with the moves since the last capture
 * or pawn move, so Stockfish sees repetitions, and with the hash table kept,
 * so each search builds on the one before. A short search can miss what the
 * next position shows at once; when two neighbours contradict each other, the
 * earlier one is searched again.
 */
import { formatScore, moverWinPercent, scoreForWhite, type MoveQuality, type WhiteScore } from '../chess/eval.js'
import type { Ending, Game, GameMove, GameResult } from '../chess/game.js'
import { formatMoveSequence, pvToSan, uciToSan } from '../chess/pv.js'
import type { Side } from '../chess/position.js'
import { engineLabel, getEngine, toEvaluation, type Evaluation } from '../engine/analyze.js'
import type { UciEngine } from '../engine/uci-engine.js'
import { nameLine, type OpeningMatch } from '../openings/openings.js'
import { averageAccuracy, rateMove, type MoveRating } from './classify.js'

export const DEFAULT_REVIEW_SECONDS = 30
export const MIN_REVIEW_SECONDS = 5
export const MAX_REVIEW_SECONDS = 120
export const DEFAULT_KEY_MOMENTS = 6
export const MAX_KEY_MOMENTS = 20

export const DEFAULT_REVIEW_DEPTH = 16
export const MIN_REVIEW_DEPTH = 8
export const MAX_REVIEW_DEPTH = 24
/** How much deeper a second look goes. */
const RECHECK_EXTRA = 4
const MIN_POSITION_MS = 20
const MAX_POSITION_MS = 5000
/** Share of the time left that first searches may use; the rest is for second looks. */
const FIRST_SEARCH_SHARE = 0.8
/** Most second searches in one review; each position gets at most one. */
const MAX_RECHECKS = 20
/** Winning chances (percentage points) between neighbours that search noise does not explain. */
const CONTRADICTION = 5
/** Below this depth the review says that it was rushed. */
const SHALLOW_DEPTH = 10
const LINE_PLIES = 8

export interface ReviewOptions {
  /** Only this side's key moments. */
  player?: Side
  maxKeyMoments?: number
  /** Search depth per position, if the time allows it. */
  depth?: number
  /** Time for the whole review. Short games finish earlier. */
  maxSeconds?: number
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

export interface SideSummary {
  moves: number
  accuracy: number | null
  best: number
  good: number
  inaccuracies: number
  mistakes: number
  blunders: number
}

export interface KeyMoment {
  /** "12. Nf3" or "12... Nc6". */
  move: string
  ply: number
  side: Side
  quality: MoveQuality
  /** Percentage points of the mover's winning chances. */
  win_chance_lost: number
  evaluation_before: Evaluation
  evaluation_after: Evaluation
  best_move: { uci: string; san: string }
  /** The engine's line instead of the move, numbered. */
  best_line: string
  /** Position before the move. */
  fen: string
}

export interface GameReview {
  players: { white: string | null; black: string | null }
  result: GameResult
  ending: Ending | null
  opening: OpeningMatch | null
  white: SideSummary
  black: SideSummary
  key_moments: KeyMoment[]
  biggest_mistake: string | null
  /** After each half-move, from White's point of view. */
  evaluations: string[]
  lowest_depth: number
  seconds: number
  engine: string
  notes: string[]
}

interface PositionEval {
  score: WhiteScore
  bestMove: string | null
  pv: string[]
  /** 0 for a finished game, which needs no search. */
  depth: number
}

/** Position `index` (0 = start) as the engine gets it: the last irreversible position and the moves since. */
export function searchPosition(game: Pick<Game, 'startFen' | 'moves'>, index: number): { fen: string; moves: string[] } {
  const fenAt = (i: number) => (i === 0 ? game.startFen : game.moves[i - 1].after)
  let base = index
  while (base > 0) {
    const [, , castling, , halfmoves] = fenAt(base).split(' ')
    if (halfmoves === '0' || castling !== fenAt(base - 1).split(' ')[2]) break
    base--
  }
  return { fen: fenAt(base), moves: game.moves.slice(base, index).map((m) => m.uci) }
}

/** The evaluations before and after `move` cannot both be right. */
function contradicts(before: PositionEval, after: PositionEval, move: GameMove): boolean {
  const gain = moverWinPercent(after.score, move.color) - moverWinPercent(before.score, move.color)
  return gain >= CONTRADICTION || (before.bestMove === move.uci && gain <= -CONTRADICTION)
}

function finishedScore(game: Game): PositionEval | null {
  if (!game.ending) return null
  const winner = game.moves[game.moves.length - 1].color
  const score: WhiteScore = game.ending === 'checkmate' ? { type: 'mate', moves: 0, winner } : { type: 'cp', cp: 0 }
  return { score, bestMove: null, pv: [], depth: 0 }
}

async function evaluatePositions(game: Game, engine: UciEngine, options: ReviewOptions): Promise<PositionEval[]> {
  const total = game.moves.length + 1
  const depth = options.depth ?? DEFAULT_REVIEW_DEPTH
  const deadline = Date.now() + (options.maxSeconds ?? DEFAULT_REVIEW_SECONDS) * 1000
  const final = finishedScore(game)
  const evals: PositionEval[] = []
  const rechecked = new Set<number>()

  const search = async (index: number, depth: number, movetimeMs: number): Promise<PositionEval> => {
    options.signal?.throwIfAborted()
    const { fen, moves } = searchPosition(game, index)
    const limits = { depth, movetimeMs, multipv: 1, hardLimitMs: movetimeMs + 1000, moves, keepHash: index > 0 }
    // One bad search must not cost the whole review; the engine restarts by itself.
    const found = await engine.analyze(fen, limits).catch(() => engine.analyze(fen, limits))
    const line = found.lines[0]
    if (!line) throw new Error(`The engine returned no evaluation for the position after ${index} half-moves`)
    return {
      score: scoreForWhite(line.score, game.moves[index]?.color ?? (game.finalFen.split(' ')[1] as 'w' | 'b')),
      bestMove: found.bestMove,
      pv: line.pv,
      depth: found.depth,
    }
  }

  for (let index = 0; index < total; index++) {
    const share = ((deadline - Date.now()) * FIRST_SEARCH_SHARE) / (total - index)
    const movetimeMs = Math.round(Math.max(MIN_POSITION_MS, Math.min(MAX_POSITION_MS, share)))
    evals[index] = final && index === total - 1 ? final : await search(index, depth, movetimeMs)

    for (let i = index - 1; i >= 0 && !rechecked.has(i) && rechecked.size < MAX_RECHECKS; i--) {
      if (!contradicts(evals[i], evals[i + 1], game.moves[i])) break
      const againMs = movetimeMs * 2
      if (Date.now() + againMs + (total - index - 1) * MIN_POSITION_MS > deadline) break
      rechecked.add(i)
      evals[i] = await search(i, depth + RECHECK_EXTRA, againMs)
    }
    options.onProgress?.(index + 1, total)
  }
  return evals
}

const round = (n: number) => Math.round(n * 10) / 10

function summarize(ratings: MoveRating[]): SideSummary {
  const count = (quality: MoveQuality) => ratings.filter((r) => r.quality === quality).length
  const accuracy = averageAccuracy(ratings.map((r) => r.accuracy))
  return {
    moves: ratings.length,
    accuracy: accuracy === null ? null : round(accuracy),
    best: count('best'),
    good: count('good'),
    inaccuracies: count('inaccuracy'),
    mistakes: count('mistake'),
    blunders: count('blunder'),
  }
}

const sideOf = (move: GameMove): Side => (move.color === 'w' ? 'white' : 'black')

const playerName = (name: string | undefined): string | null => (name && !/^\?*$/.test(name.trim()) ? name.trim() : null)

export async function reviewGame(game: Game, options: ReviewOptions = {}, engine: UciEngine = getEngine()): Promise<GameReview> {
  const started = Date.now()
  const { moves } = game
  const evals = await evaluatePositions(game, engine, options)
  const ratings = moves.map((move, i) =>
    rateMove({ mover: move.color, before: evals[i].score, after: evals[i + 1].score, playedUci: move.uci, bestUci: evals[i].bestMove })
  )

  const costly = moves
    .map((move, i) => ({ move, i, rating: ratings[i] }))
    .filter(({ move, i, rating }) => {
      const wanted = !options.player || sideOf(move) === options.player
      return wanted && evals[i].bestMove && rating.quality !== 'best' && rating.quality !== 'good'
    })
    .sort((a, b) => b.rating.drop - a.rating.drop || a.i - b.i)
    .slice(0, options.maxKeyMoments ?? DEFAULT_KEY_MOMENTS)

  const key_moments = [...costly]
    .sort((a, b) => a.i - b.i)
    .map(({ move, i, rating }): KeyMoment => {
      const best = evals[i].bestMove!
      return {
        move: move.label,
        ply: i + 1,
        side: sideOf(move),
        quality: rating.quality,
        win_chance_lost: round(rating.drop),
        evaluation_before: toEvaluation(evals[i].score),
        evaluation_after: toEvaluation(evals[i + 1].score),
        best_move: { uci: best, san: uciToSan(move.before, best) ?? best },
        best_line: formatMoveSequence(move.before, pvToSan(move.before, evals[i].pv, LINE_PLIES).san),
        fen: move.before,
      }
    })

  const depths = evals.filter((e) => e.depth > 0).map((e) => e.depth)
  const lowest_depth = Math.min(...depths)
  const notes = [...game.notes]
  if (game.result === '*' && !game.ending) {
    notes.push('This game has no result yet. Review only finished games: engine help in a game that is still being played breaks Chess.com and Lichess rules.')
  }
  if (lowest_depth < Math.min(SHALLOW_DEPTH, options.depth ?? SHALLOW_DEPTH)) {
    notes.push(`Some positions were searched only to depth ${lowest_depth}. Allow more seconds for firmer verdicts.`)
  }

  return {
    players: { white: playerName(game.headers.White), black: playerName(game.headers.Black) },
    result: game.result,
    ending: game.ending,
    opening: nameLine(moves.map((m) => m.after)).opening,
    white: summarize(ratings.filter((_, i) => moves[i].color === 'w')),
    black: summarize(ratings.filter((_, i) => moves[i].color === 'b')),
    key_moments,
    biggest_mistake: costly[0]?.move.label ?? null,
    evaluations: evals.slice(1).map((e) => formatScore(e.score)),
    lowest_depth,
    seconds: round((Date.now() - started) / 1000),
    engine: engineLabel(engine),
    notes,
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** A short human-readable summary of a review. */
export function formatReview(r: GameReview): string {
  const names = `${r.players.white ?? 'White'} vs ${r.players.black ?? 'Black'}`
  const out = [`${names}, ${r.result === '*' ? 'no result' : r.result}${r.ending ? ` (${r.ending.replace(/_/g, ' ')})` : ''}`]
  if (r.opening) out.push(`Opening: ${r.opening.eco} ${r.opening.name}`)
  for (const [label, s] of [['White', r.white], ['Black', r.black]] as const) {
    if (!s.moves) continue
    out.push(
      `${label}: accuracy ${s.accuracy}%, ${plural(s.inaccuracies, 'inaccuracy', 'inaccuracies')}, ` +
        `${plural(s.mistakes, 'mistake', 'mistakes')}, ${plural(s.blunders, 'blunder', 'blunders')} in ${plural(s.moves, 'move', 'moves')}`
    )
  }
  out.push('')
  if (r.key_moments.length) {
    out.push("Key moments (evaluations in pawns, White's point of view):")
    for (const k of r.key_moments) {
      out.push(`- ${k.move}: ${k.quality}, ${k.evaluation_before.text} to ${k.evaluation_after.text}. Better: ${k.best_line || k.best_move.san}`)
    }
    if (r.key_moments.length > 1) out.push(`Costliest: ${r.biggest_mistake}`)
  } else out.push('No inaccuracies, mistakes or blunders found.')
  out.push('', `${r.engine}, at least depth ${r.lowest_depth} per position, ${r.seconds} s`)
  for (const note of r.notes) out.push(`Note: ${note}`)
  if (r.opening?.guide_url) out.push(`Opening guide: ${r.opening.guide_url}`)
  return out.join('\n')
}
