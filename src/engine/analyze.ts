/**
 * analyze_position: validates the FEN, runs the engine and turns its UCI
 * output into SAN lines and White's-view evaluations.
 */
import { formatScore, scoreForWhite, winPercent, type WhiteScore } from '../chess/eval.js'
import { parsePosition, sideToMove, type PositionErrorCode, type Side } from '../chess/position.js'
import { formatMoveSequence, pvToSan, uciToSan } from '../chess/pv.js'
import type { UciScore } from '../chess/uci.js'
import { UciEngine } from './uci-engine.js'

export const DEFAULT_DEPTH = 18
export const MAX_DEPTH = 30
export const MAX_MOVETIME_MS = 10_000
export const MAX_MULTIPV = 5
/** Plies of each line returned (engine PVs can be much longer and less reliable). */
export const MAX_LINE_PLIES = 16
/** Default wall-clock cap for one search, so a deep search cannot outlast client timeouts. */
export const DEFAULT_MAX_TIME_MS = 30_000

export interface AnalyzeInput {
  fen: string
  depth?: number
  movetime_ms?: number
  multipv?: number
}

/** An evaluation from White's point of view. */
export interface Evaluation {
  /** Centipawns, positive = White is better. Absent for mate scores. */
  cp?: number
  /** Moves to mate: positive = White mates, negative = Black mates, 0 = already mate. */
  mate?: number
  /** "+0.31", "-1.20", "#3" (White mates in 3), "#-2" (Black mates in 2), "1-0"/"0-1" when mated. */
  text: string
  /** White's winning chances in percent (Lichess win% formula). */
  white_win_chance: number
}

export interface AnalysisLine {
  rank: number
  evaluation: Evaluation
  depth: number
  san: string[]
  uci: string[]
  /** Numbered SAN, e.g. "12... Nc6 13. Bb5". */
  text: string
}

export interface AnalysisResult {
  fen: string
  side_to_move: Side
  best_move: { uci: string; san: string } | null
  evaluation: Evaluation
  lines: AnalysisLine[]
  depth: number
  nodes: number
  time_ms: number
  /** "checkmate" or "stalemate" when the side to move has no legal moves (no search is run). */
  game_over?: 'checkmate' | 'stalemate'
  /** The wall-clock cap stopped the search early; depth is lower than requested. */
  stopped_by_time_limit: boolean
  engine: string
  notes: string[]
}

export class AnalysisError extends Error {
  constructor(readonly code: PositionErrorCode | 'invalid_limits' | 'engine_error', message: string) {
    super(message)
  }
}

export function toEvaluation(score: WhiteScore): Evaluation {
  const white_win_chance = Math.round(winPercent(score) * 10) / 10
  if (score.type === 'cp') return { cp: score.cp, text: formatScore(score), white_win_chance }
  const mate = score.winner === 'w' ? score.moves : -score.moves
  return { mate: mate + 0, text: formatScore(score), white_win_chance }
}

function maxTimeFromEnv(): number {
  const raw = process.env.STOCKFISH_MAX_TIME_MS?.trim()
  if (!raw) return DEFAULT_MAX_TIME_MS
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1000 || value > 600_000) {
    throw new AnalysisError('invalid_limits', `STOCKFISH_MAX_TIME_MS must be an integer from 1000 to 600000, got "${raw}"`)
  }
  return value
}

function checkInt(name: string, value: number | undefined, min: number, max: number): void {
  if (value === undefined) return
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new AnalysisError('invalid_limits', `${name} must be an integer from ${min} to ${max}, got ${value}`)
  }
}

let sharedEngine: UciEngine | null = null

/** The process-wide engine, created on first use. */
export function getEngine(): UciEngine {
  sharedEngine ??= new UciEngine()
  return sharedEngine
}

export function shutdownEngine(): void {
  sharedEngine?.kill()
}

export function engineLabel(engine: UciEngine): string {
  const name = engine.name ?? 'Stockfish'
  return engine.spec.kind === 'wasm' ? `${name} (bundled, runs locally)` : `${name} (STOCKFISH_PATH, runs locally)`
}

export async function analyzePosition(input: AnalyzeInput, engine: UciEngine = getEngine()): Promise<AnalysisResult> {
  checkInt('depth', input.depth, 1, MAX_DEPTH)
  checkInt('movetime_ms', input.movetime_ms, 50, MAX_MOVETIME_MS)
  checkInt('multipv', input.multipv, 1, MAX_MULTIPV)

  const position = parsePosition(input.fen)
  if (!position.ok) throw new AnalysisError(position.code, position.message)
  const { fen, chess, notes } = position
  const side = sideToMove(fen)
  const mover = side === 'white' ? 'w' : 'b'

  if (chess.isCheckmate() || chess.isStalemate()) {
    const checkmate = chess.isCheckmate()
    const score: UciScore = checkmate ? { type: 'mate', value: 0 } : { type: 'cp', value: 0 }
    return {
      fen,
      side_to_move: side,
      best_move: null,
      evaluation: toEvaluation(scoreForWhite(score, mover)),
      lines: [],
      depth: 0,
      nodes: 0,
      time_ms: 0,
      game_over: checkmate ? 'checkmate' : 'stalemate',
      stopped_by_time_limit: false,
      engine: engineLabel(engine),
      notes,
    }
  }

  const multipv = Math.min(input.multipv ?? 1, chess.moves().length)
  const movetimeMs = input.movetime_ms
  // A time-only search still stops at MAX_DEPTH (reached instantly in simple endgames).
  const depth = input.depth ?? (movetimeMs === undefined ? DEFAULT_DEPTH : MAX_DEPTH)

  let search
  try {
    search = await engine.analyze(fen, { depth, movetimeMs, multipv, hardLimitMs: maxTimeFromEnv() })
  } catch (err) {
    if (err instanceof AnalysisError) throw err
    throw new AnalysisError('engine_error', `Engine failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  const lines: AnalysisLine[] = search.lines.map((line) => {
    const uci = line.pv.slice(0, MAX_LINE_PLIES)
    const { san } = pvToSan(fen, uci)
    const legalUci = uci.slice(0, san.length)
    return {
      rank: line.multipv,
      evaluation: toEvaluation(scoreForWhite(line.score, mover)),
      depth: line.depth,
      san,
      uci: legalUci,
      text: formatMoveSequence(fen, san),
    }
  })

  const bestUci = search.bestMove ?? lines[0]?.uci[0] ?? null
  const bestSan = bestUci ? uciToSan(fen, bestUci) : null
  if (!bestUci || !bestSan || lines.length === 0) {
    throw new AnalysisError('engine_error', 'The engine returned no usable move for this position')
  }

  return {
    fen,
    side_to_move: side,
    best_move: { uci: bestUci, san: bestSan },
    evaluation: lines[0].evaluation,
    lines,
    depth: search.depth,
    nodes: search.nodes,
    time_ms: search.timeMs,
    stopped_by_time_limit: search.stoppedByTimeLimit,
    engine: engineLabel(engine),
    notes,
  }
}

function describeEvaluation(e: Evaluation): string {
  if (e.mate !== undefined) {
    if (e.mate === 0) return `${e.text} (checkmate)`
    const winner = e.mate > 0 ? 'White' : 'Black'
    return `${e.text} (${winner} mates in ${Math.abs(e.mate)})`
  }
  return `${e.text} (pawns, White's point of view; White win chance ${e.white_win_chance}%)`
}

/** A short human-readable summary of an analysis. */
export function formatAnalysis(r: AnalysisResult): string {
  const out: string[] = []
  out.push(`Position (${r.side_to_move} to move): ${r.fen}`)
  if (r.game_over === 'checkmate') {
    out.push(`Checkmate: ${r.side_to_move === 'white' ? 'Black' : 'White'} has won. No legal moves.`)
    return out.join('\n')
  }
  if (r.game_over === 'stalemate') {
    out.push('Stalemate: the game is drawn. No legal moves.')
    return out.join('\n')
  }
  out.push(`Best move: ${r.best_move?.san} (${r.best_move?.uci})`)
  out.push(`Evaluation: ${describeEvaluation(r.evaluation)}`)
  out.push(
    `Depth ${r.depth}, ${r.nodes.toLocaleString('en-US')} nodes, ${r.time_ms} ms, ${r.engine}` +
      (r.stopped_by_time_limit ? ' (stopped by the time limit)' : '')
  )
  if (r.lines.length > 1) {
    out.push('', 'Top lines:')
    for (const line of r.lines) out.push(`${line.rank}. ${line.evaluation.text.padEnd(6)} ${line.text}`)
  } else if (r.lines[0]) {
    out.push(`Line: ${r.lines[0].text}`)
  }
  for (const note of r.notes) out.push(`Note: ${note}`)
  return out.join('\n')
}
