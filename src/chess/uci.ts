/**
 * UCI output parsing for anything that reads Stockfish's text protocol.
 * Pure and browser-safe.
 *
 * Scores are as UCI reports them: from the point of view of the side to move
 * in the searched position. `eval.ts` converts them to White's point of view.
 */

export type UciScore = { type: 'cp' | 'mate'; value: number }

export interface UciInfo {
  depth?: number
  seldepth?: number
  /** 1-based; UCI omits it when MultiPV is 1. */
  multipv: number
  score?: UciScore
  /** Set on `lowerbound`/`upperbound` lines: the score is a bound, the PV may be cut short. */
  bound?: 'lower' | 'upper'
  nodes?: number
  nps?: number
  timeMs?: number
  hashfull?: number
  pv?: string[]
  wdl?: [number, number, number]
  currmove?: string
  /** Text after `info string`. */
  string?: string
}

export type UciMessage =
  | { type: 'info'; info: UciInfo }
  | { type: 'bestmove'; bestMove: string | null; ponder?: string }
  | { type: 'uciok' }
  | { type: 'readyok' }
  | { type: 'id'; name: string; value: string }
  | { type: 'option'; raw: string }
  | { type: 'other'; raw: string }

const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/

export function isUciMove(s: string): boolean {
  return UCI_MOVE.test(s)
}

const INT_FIELDS: Record<string, keyof UciInfo> = {
  depth: 'depth',
  seldepth: 'seldepth',
  multipv: 'multipv',
  nodes: 'nodes',
  nps: 'nps',
  time: 'timeMs',
  hashfull: 'hashfull',
}

/** Parses one `info ...` line. Unknown tokens are skipped. */
export function parseInfo(line: string): UciInfo {
  const tokens = line.trim().split(/\s+/)
  const info: UciInfo = { multipv: 1 }
  let i = tokens[0] === 'info' ? 1 : 0
  while (i < tokens.length) {
    const key = tokens[i]
    if (key === 'string') {
      info.string = tokens.slice(i + 1).join(' ')
      break
    }
    if (key === 'pv') {
      info.pv = tokens.slice(i + 1).filter(isUciMove)
      break
    }
    if (key === 'score') {
      const kind = tokens[i + 1]
      const value = Number(tokens[i + 2])
      if ((kind === 'cp' || kind === 'mate') && Number.isFinite(value)) {
        info.score = { type: kind, value }
      }
      i += 3
      // Bounds come right after the score value.
      if (tokens[i] === 'lowerbound' || tokens[i] === 'upperbound') {
        info.bound = tokens[i] === 'lowerbound' ? 'lower' : 'upper'
        i++
      }
      continue
    }
    if (key === 'wdl') {
      const w = Number(tokens[i + 1])
      const d = Number(tokens[i + 2])
      const l = Number(tokens[i + 3])
      if ([w, d, l].every(Number.isFinite)) info.wdl = [w, d, l]
      i += 4
      continue
    }
    if (key === 'currmove') {
      info.currmove = tokens[i + 1]
      i += 2
      continue
    }
    const field = INT_FIELDS[key]
    if (field) {
      const n = Number(tokens[i + 1])
      if (Number.isFinite(n)) (info as unknown as Record<string, number>)[field] = n
      i += 2
      continue
    }
    i++
  }
  return info
}

/** Classifies and parses one line of engine output. */
export function parseUciLine(raw: string): UciMessage {
  const line = raw.trim()
  if (line.startsWith('info ') || line === 'info') return { type: 'info', info: parseInfo(line) }
  if (line.startsWith('bestmove')) {
    const tokens = line.split(/\s+/)
    const move = tokens[1]
    const ponderIdx = tokens.indexOf('ponder')
    const ponder = ponderIdx > 0 && tokens[ponderIdx + 1] && isUciMove(tokens[ponderIdx + 1])
      ? tokens[ponderIdx + 1]
      : undefined
    return {
      type: 'bestmove',
      bestMove: move && isUciMove(move) ? move : null,
      ...(ponder ? { ponder } : {}),
    }
  }
  if (line === 'uciok') return { type: 'uciok' }
  if (line === 'readyok') return { type: 'readyok' }
  if (line.startsWith('id ')) {
    const m = /^id\s+(\S+)\s+(.*)$/.exec(line)
    if (m) return { type: 'id', name: m[1], value: m[2] }
  }
  if (line.startsWith('option ')) return { type: 'option', raw: line }
  return { type: 'other', raw: line }
}

/** One principal variation as shown to the user. */
export interface EngineLine {
  multipv: number
  depth: number
  seldepth?: number
  score: UciScore
  pv: string[]
  nodes?: number
  nps?: number
  timeMs?: number
}

/**
 * Keeps the latest *exact* line per MultiPV slot during one search.
 *
 * Bound lines (`lowerbound`/`upperbound`) are ignored: their score is not
 * final and Stockfish often cuts their PV to one or two moves. They are common
 * right after a timed search stops (seen in the captured SF19 transcript).
 */
export class LineTracker {
  private slots = new Map<number, EngineLine>()
  /** `info depth 0 score ...` with no PV: the position is mate or stalemate. */
  terminalScore: UciScore | null = null
  depth = 0
  nodes = 0
  nps = 0
  timeMs = 0

  constructor(private readonly maxLines: number) {}

  /** Returns true when the visible lines changed. */
  push(info: UciInfo): boolean {
    if (info.nodes !== undefined) this.nodes = info.nodes
    if (info.nps !== undefined) this.nps = info.nps
    if (info.timeMs !== undefined) this.timeMs = info.timeMs
    if (info.depth === 0 && info.score && !info.pv) {
      this.terminalScore = info.score
      return true
    }
    if (info.bound || !info.score || !info.pv || info.pv.length === 0 || !info.depth) return false
    if (info.multipv < 1 || info.multipv > this.maxLines) return false
    this.slots.set(info.multipv, {
      multipv: info.multipv,
      depth: info.depth,
      seldepth: info.seldepth,
      score: info.score,
      pv: info.pv,
      nodes: info.nodes,
      nps: info.nps,
      timeMs: info.timeMs,
    })
    if (info.multipv === 1) this.depth = info.depth
    return true
  }

  lines(): EngineLine[] {
    return Array.from(this.slots.values()).sort((a, b) => a.multipv - b.multipv)
  }
}
