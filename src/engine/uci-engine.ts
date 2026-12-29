/**
 * Runs a UCI chess engine as a child process and talks to it over stdin/stdout.
 *
 * By default the engine is the bundled Stockfish 19 (stockfish.js lite,
 * single-threaded WebAssembly), started as `node stockfish-19-lite-single.js`:
 * that build has a Node entry point that reads UCI commands from stdin. With
 * STOCKFISH_PATH set, a native Stockfish binary is used instead.
 *
 * One process is started lazily and reused; searches run one at a time.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { LineTracker, parseUciLine, type EngineLine, type UciScore } from '../chess/uci.js'

/** The vendored engine, relative to dist/engine/ (and src/engine/ under vitest). */
export const BUNDLED_ENGINE_JS = fileURLToPath(
  new URL('../../engine/stockfish-19-lite-single.js', import.meta.url)
)

export interface EngineSpec {
  command: string
  args: string[]
  kind: 'wasm' | 'native'
  hashMb: number
  threads: number
}

function intFromEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}"`)
  }
  return value
}

/** The engine to run, from the environment (STOCKFISH_PATH, STOCKFISH_HASH_MB, STOCKFISH_THREADS). */
export function engineSpecFromEnv(): EngineSpec {
  const native = process.env.STOCKFISH_PATH?.trim()
  if (native) {
    return {
      command: native,
      args: [],
      kind: 'native',
      hashMb: intFromEnv('STOCKFISH_HASH_MB', 64, 1, 4096),
      threads: intFromEnv('STOCKFISH_THREADS', 1, 1, 256),
    }
  }
  return {
    command: process.execPath,
    args: [BUNDLED_ENGINE_JS],
    kind: 'wasm',
    hashMb: intFromEnv('STOCKFISH_HASH_MB', 64, 1, 1024),
    // The bundled build is single-threaded.
    threads: 1,
  }
}

export interface SearchLimits {
  depth?: number
  movetimeMs?: number
  multipv: number
  /** Wall-clock cap: the search is stopped after this long and returns what it has. */
  hardLimitMs: number
  /** UCI moves played from the FEN before searching, so that repetitions count. */
  moves?: string[]
  /** Keep what earlier searches learned (consecutive positions of one game). */
  keepHash?: boolean
}

export interface SearchResult {
  bestMove: string | null
  ponder?: string
  lines: EngineLine[]
  /** `info depth 0 score mate 0` (no moves): the side to move is mated or stalemated. */
  terminalScore: UciScore | null
  depth: number
  nodes: number
  nps: number
  timeMs: number
  /** True when the wall-clock cap stopped the search before its depth/movetime limit. */
  stoppedByTimeLimit: boolean
}

type LineListener = (line: string) => void

export interface EngineTimeouts {
  /** Waiting for `uciok` after start. */
  startMs: number
  /** Waiting for `readyok`. */
  readyMs: number
  /** Waiting for `bestmove` after sending `stop`. */
  stopGraceMs: number
}

const DEFAULT_TIMEOUTS: EngineTimeouts = { startMs: 20_000, readyMs: 10_000, stopGraceMs: 5_000 }

export class UciEngine {
  private proc: ChildProcessWithoutNullStreams | null = null
  private starting: Promise<void> | null = null
  private listeners = new Set<LineListener>()
  private exitListeners = new Set<(reason: string) => void>()
  private queue: Promise<unknown> = Promise.resolve()
  /** From `id name` (e.g. "Stockfish 19 Lite WASM"). */
  name: string | null = null

  constructor(
    readonly spec: EngineSpec = engineSpecFromEnv(),
    private readonly timeouts: EngineTimeouts = DEFAULT_TIMEOUTS
  ) {}

  /** The engine's process id while it runs. */
  get pid(): number | undefined {
    return this.proc?.pid
  }

  /** Runs `job` after every earlier job has finished. */
  private serialize<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job)
    this.queue = run.catch(() => undefined)
    return run
  }

  private send(command: string): void {
    if (!this.proc) throw new Error('Engine is not running')
    this.proc.stdin.write(command + '\n')
  }

  /**
   * Resolves with the first line for which `onLine` returns true. Rejects on
   * timeout or if the engine exits first.
   */
  private waitFor(onLine: (line: string) => boolean, timeoutMs: number, what: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer)
        this.listeners.delete(listener)
        this.exitListeners.delete(onExit)
      }
      const listener: LineListener = (line) => {
        if (onLine(line)) {
          cleanup()
          resolve(line)
        }
      }
      const onExit = (reason: string) => {
        cleanup()
        reject(new Error(`Engine exited while waiting for ${what} (${reason})`))
      }
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error(`Timed out after ${timeoutMs} ms waiting for ${what}`))
      }, timeoutMs)
      this.listeners.add(listener)
      this.exitListeners.add(onExit)
    })
  }

  private async start(): Promise<void> {
    const { command, args, kind } = this.spec
    if (kind === 'wasm' && !existsSync(BUNDLED_ENGINE_JS)) {
      throw new Error(`Bundled engine not found at ${BUNDLED_ENGINE_JS}`)
    }
    const proc = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.proc = proc
    // stderr is not part of UCI; drain it so the pipe never fills up.
    proc.stderr.resume()
    proc.stdin.on('error', () => undefined)

    // Output of a process that kill() replaced must not reach the new one's waiters.
    createInterface({ input: proc.stdout }).on('line', (line) => {
      if (this.proc !== proc) return
      for (const listener of Array.from(this.listeners)) listener(line)
    })
    const exited = (reason: string) => {
      if (this.proc !== proc) return // kill() already told the waiters
      this.proc = null
      this.starting = null
      this.notifyExit(reason)
    }
    proc.on('error', (err) => exited(err.message))
    proc.on('exit', (code, signal) => exited(signal ? `signal ${signal}` : `exit code ${code}`))

    const uciok = this.waitFor((line) => {
      const msg = parseUciLine(line)
      if (msg.type === 'id' && msg.name === 'name') this.name = msg.value
      return msg.type === 'uciok'
    }, this.timeouts.startMs, 'uciok')
    this.send('uci')
    await uciok
    this.send(`setoption name Hash value ${this.spec.hashMb}`)
    if (this.spec.threads > 1) this.send(`setoption name Threads value ${this.spec.threads}`)
    await this.isReady()
  }

  private async isReady(): Promise<void> {
    const ready = this.waitFor((line) => line.trim() === 'readyok', this.timeouts.readyMs, 'readyok')
    this.send('isready')
    await ready
  }

  private ensureStarted(): Promise<void> {
    if (this.proc && this.starting) return this.starting
    this.starting = this.start().catch((err) => {
      this.kill()
      throw err
    })
    return this.starting
  }

  /** Searches `fen`, which must already be validated and normalized (and `limits.moves` legal). */
  analyze(fen: string, limits: SearchLimits): Promise<SearchResult> {
    return this.serialize(() => this.search(fen, limits))
  }

  private async search(fen: string, limits: SearchLimits): Promise<SearchResult> {
    await this.ensureStarted()

    const tracker = new LineTracker(limits.multipv)
    let stoppedByTimeLimit = false
    const collect: LineListener = (line) => {
      const msg = parseUciLine(line)
      if (msg.type === 'info') tracker.push(msg.info)
    }

    const parts = ['go']
    if (limits.depth !== undefined) parts.push('depth', String(limits.depth))
    if (limits.movetimeMs !== undefined) parts.push('movetime', String(limits.movetimeMs))

    let stopTimer: NodeJS.Timeout | undefined
    let line: string
    try {
      this.send(`setoption name MultiPV value ${limits.multipv}`)
      // A fresh hash for every position keeps results independent of earlier calls.
      if (!limits.keepHash) this.send('ucinewgame')
      await this.isReady()

      this.listeners.add(collect)
      const bestmove = this.waitFor(
        (l) => l.startsWith('bestmove'),
        limits.hardLimitMs + this.timeouts.stopGraceMs,
        'bestmove'
      )
      stopTimer = setTimeout(() => {
        stoppedByTimeLimit = true
        try {
          this.send('stop')
        } catch {
          // The exit listener rejects `bestmove`.
        }
      }, limits.hardLimitMs)

      this.send(`position fen ${fen}${limits.moves?.length ? ` moves ${limits.moves.join(' ')}` : ''}`)
      this.send(parts.join(' '))
      line = await bestmove
    } catch (err) {
      // A hung or crashed engine is replaced on the next call.
      this.kill()
      throw err
    } finally {
      clearTimeout(stopTimer)
      this.listeners.delete(collect)
    }

    const msg = parseUciLine(line)
    const best = msg.type === 'bestmove' ? msg : { bestMove: null, ponder: undefined }
    return {
      bestMove: best.bestMove,
      ...(best.ponder ? { ponder: best.ponder } : {}),
      lines: tracker.lines(),
      terminalScore: tracker.terminalScore,
      depth: tracker.depth,
      nodes: tracker.nodes,
      nps: tracker.nps,
      timeMs: tracker.timeMs,
      stoppedByTimeLimit,
    }
  }

  private notifyExit(reason: string): void {
    for (const listener of Array.from(this.exitListeners)) listener(reason)
  }

  /** Stops the engine process. A later analyze() starts a new one. */
  kill(): void {
    const proc = this.proc
    this.proc = null
    this.starting = null
    if (!proc) return
    this.notifyExit('engine stopped')
    try {
      proc.stdin.end('quit\n')
    } catch {
      // Already gone.
    }
    proc.kill()
  }
}
