import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'
import { afterAll, describe, expect, it } from 'vitest'
import { AnalysisError, analyzePosition, formatAnalysis } from '../src/engine/analyze.js'
import { UciEngine, engineSpecFromEnv } from '../src/engine/uci-engine.js'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const engine = new UciEngine(engineSpecFromEnv())

afterAll(() => engine.kill())

describe('analyze_position (bundled Stockfish 19 WASM)', () => {
  it('finds mate in one: Rd8#', async () => {
    const r = await analyzePosition({ fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1' }, engine)
    expect(r.best_move).toEqual({ uci: 'd1d8', san: 'Rd8#' })
    expect(r.evaluation.mate).toBe(1)
    expect(r.evaluation.text).toBe('#1')
    expect(r.lines[0].text).toBe('1. Rd8#')
    expect(r.engine).toMatch(/^Stockfish 19/)
    expect(formatAnalysis(r)).toContain('White mates in 1')
  })

  it('reports mate for Black as negative (White point of view)', async () => {
    const r = await analyzePosition({ fen: '3r2k1/8/8/8/8/8/5PPP/6K1 b - - 0 1' }, engine)
    expect(r.best_move?.san).toBe('Rd1#')
    expect(r.evaluation.mate).toBe(-1)
    expect(r.evaluation.text).toBe('#-1')
  })

  it('analyzes the starting position to the default depth with a legal move', async () => {
    const r = await analyzePosition({ fen: START }, engine)
    expect(r.depth).toBeGreaterThanOrEqual(18)
    expect(r.stopped_by_time_limit).toBe(false)
    const legal = new Chess().moves({ verbose: true }).map((m) => m.lan)
    expect(legal).toContain(r.best_move?.uci)
    expect(r.evaluation.cp).toBeGreaterThan(-100)
    expect(r.evaluation.cp).toBeLessThan(100)
    expect(r.lines[0].san.length).toBeGreaterThan(3)
  })

  it('returns several distinct lines with multipv', async () => {
    const r = await analyzePosition({ fen: START, depth: 12, multipv: 3 }, engine)
    expect(r.lines).toHaveLength(3)
    expect(new Set(r.lines.map((l) => l.uci[0])).size).toBe(3)
    expect(r.lines.map((l) => l.rank)).toEqual([1, 2, 3])
    expect(r.best_move?.uci).toBe(r.lines[0].uci[0])
  })

  it('caps multipv at the number of legal moves', async () => {
    // White king in the corner with only two moves.
    const r = await analyzePosition({ fen: 'k7/8/8/8/8/8/1r6/7K w - - 0 1', depth: 8, multipv: 5 }, engine)
    expect(r.lines.length).toBeLessThanOrEqual(2)
  })

  it('honours movetime_ms on its own', async () => {
    const started = Date.now()
    const r = await analyzePosition({ fen: START, movetime_ms: 300 }, engine)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(r.best_move).not.toBeNull()
  })

  it('stops at the wall-clock cap and still returns a move', async () => {
    process.env.STOCKFISH_MAX_TIME_MS = '1500'
    try {
      const fen = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 8'
      const started = Date.now()
      const r = await analyzePosition({ fen, depth: 30 }, engine)
      expect(Date.now() - started).toBeLessThan(6000)
      expect(r.stopped_by_time_limit).toBe(true)
      expect(r.depth).toBeLessThan(30)
      expect(r.best_move).not.toBeNull()
    } finally {
      delete process.env.STOCKFISH_MAX_TIME_MS
    }
  })

  it('keeps working after the cap (the engine is still in sync)', async () => {
    const r = await analyzePosition({ fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', depth: 10 }, engine)
    expect(r.best_move?.san).toBe('Rd8#')
  })

  it('handles checkmate and stalemate without searching', async () => {
    const mated = await analyzePosition({ fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' }, engine)
    expect(mated.game_over).toBe('checkmate')
    expect(mated.best_move).toBeNull()
    expect(mated.evaluation).toMatchObject({ mate: 0, text: '0-1' })

    const stalemate = await analyzePosition({ fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' }, engine)
    expect(stalemate.game_over).toBe('stalemate')
    expect(stalemate.evaluation).toMatchObject({ cp: 0, text: '0.00' })
  })

  it('accepts a FEN without move counters and normalizes it', async () => {
    const r = await analyzePosition({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3', depth: 8 }, engine)
    expect(r.fen).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
    expect(r.notes.join(' ')).toMatch(/move number/)
    expect(r.notes.join(' ')).toMatch(/En passant square "e3" was cleared/)
    expect(r.side_to_move).toBe('black')
  })

  it('rejects positions the engine cannot search, with a stable code', async () => {
    await expect(analyzePosition({ fen: '8/8/8/8/8/8/8/K7 w - - 0 1' }, engine)).rejects.toMatchObject({
      code: 'king_count',
    })
    await expect(analyzePosition({ fen: 'not a fen' }, engine)).rejects.toBeInstanceOf(AnalysisError)
    await expect(analyzePosition({ fen: START, depth: 99 }, engine)).rejects.toMatchObject({ code: 'invalid_limits' })
  })
})

describe('UciEngine', () => {
  it('reports a missing native binary as an error, not a hang', async () => {
    const broken = new UciEngine({
      command: '/nonexistent/stockfish',
      args: [],
      kind: 'native',
      hashMb: 16,
      threads: 1,
    })
    await expect(analyzePosition({ fen: START, depth: 5 }, broken)).rejects.toMatchObject({ code: 'engine_error' })
    broken.kill()
  })

  it('kills an engine that stops answering and starts a new one on the next call', async () => {
    const marker = join(mkdtempSync(join(tmpdir(), 'fake-uci-')), 'hung-pid')
    const fake = fileURLToPath(new URL('./fixtures/fake-uci-engine.mjs', import.meta.url))
    const flaky = new UciEngine(
      { command: process.execPath, args: [fake, marker], kind: 'native', hashMb: 16, threads: 1 },
      { startMs: 10_000, readyMs: 300, stopGraceMs: 300 }
    )
    // The first process answers isready at start-up, then never again.
    await expect(analyzePosition({ fen: START, depth: 5 }, flaky)).rejects.toMatchObject({
      code: 'engine_error',
      message: expect.stringMatching(/readyok/),
    })
    expect(flaky.pid).toBeUndefined()
    const hungPid = Number(readFileSync(marker, 'utf8'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(() => process.kill(hungPid, 0)).toThrow()

    const r = await analyzePosition({ fen: START, depth: 5 }, flaky)
    expect(r.best_move).toEqual({ uci: 'e2e4', san: 'e4' })
    expect(r.engine).toBe('FakeFish (STOCKFISH_PATH, runs locally)')
    flaky.kill()
  })
})
