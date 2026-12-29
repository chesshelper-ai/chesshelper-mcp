import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LineTracker, parseInfo, parseUciLine } from '../../src/chess/uci.js'

const fixture = (name: string) => readFileSync(join(import.meta.dirname, '__fixtures__', name), 'utf8').split('\n')

/** Feeds a transcript through the tracker the way the engine wrapper does. */
function replay(lines: string[], multiPv: number) {
  const tracker = new LineTracker(multiPv)
  let best: { bestMove: string | null; ponder?: string } | null = null
  for (const line of lines) {
    const msg = parseUciLine(line)
    if (msg.type === 'info') tracker.push(msg.info)
    if (msg.type === 'bestmove') best = { bestMove: msg.bestMove, ponder: msg.ponder }
  }
  return { tracker, best }
}

describe('parseInfo', () => {
  it('parses a full SF19 info line', () => {
    const info = parseInfo(
      'info depth 12 seldepth 19 multipv 1 score cp 31 nodes 70353 nps 827682 hashfull 25 time 85 pv e2e4 e7e6 d2d4',
    )
    expect(info).toEqual({
      depth: 12,
      seldepth: 19,
      multipv: 1,
      score: { type: 'cp', value: 31 },
      nodes: 70353,
      nps: 827682,
      hashfull: 25,
      timeMs: 85,
      pv: ['e2e4', 'e7e6', 'd2d4'],
    })
  })

  it('parses mate scores for and against the side to move', () => {
    expect(parseInfo('info depth 10 multipv 1 score mate 1 pv d1d8').score).toEqual({ type: 'mate', value: 1 })
    expect(parseInfo('info depth 12 multipv 1 score mate -2 pv a1a2 h1d1').score).toEqual({ type: 'mate', value: -2 })
  })

  it('marks bound lines', () => {
    const info = parseInfo('info depth 22 seldepth 23 multipv 2 score cp 24 upperbound nodes 2126708 time 2000 pv d2d4 g8f6')
    expect(info.bound).toBe('upper')
    expect(info.score).toEqual({ type: 'cp', value: 24 })
    expect(info.nodes).toBe(2126708)
    expect(parseInfo('info depth 5 score cp 10 lowerbound pv e2e4').bound).toBe('lower')
  })

  it('defaults multipv to 1 and keeps info strings', () => {
    expect(parseInfo('info depth 3 score cp 5 pv e2e4').multipv).toBe(1)
    expect(parseInfo('info string NNUE evaluation using nn.nnue').string).toBe('NNUE evaluation using nn.nnue')
  })

  it('reads promotions in the PV and drops junk tokens', () => {
    expect(parseInfo('info depth 4 score cp 900 pv e7e8q 0000 a1a2').pv).toEqual(['e7e8q', 'a1a2'])
  })

  it('parses wdl and currmove', () => {
    const info = parseInfo('info depth 30 currmove e2e4 currmovenumber 1 score cp 20 wdl 120 820 60 pv e2e4')
    expect(info.currmove).toBe('e2e4')
    expect(info.wdl).toEqual([120, 820, 60])
  })
})

describe('parseUciLine', () => {
  it('classifies protocol lines', () => {
    expect(parseUciLine('uciok')).toEqual({ type: 'uciok' })
    expect(parseUciLine('readyok')).toEqual({ type: 'readyok' })
    expect(parseUciLine('id name Stockfish 19 Lite WASM')).toEqual({
      type: 'id',
      name: 'name',
      value: 'Stockfish 19 Lite WASM',
    })
    expect(parseUciLine('option name Hash type spin default 16 min 1 max 33554432').type).toBe('option')
    expect(parseUciLine('Stockfish 19 Lite WASM by the Stockfish developers').type).toBe('other')
  })

  it('parses bestmove with and without ponder', () => {
    expect(parseUciLine('bestmove e2e4 ponder e7e5')).toEqual({ type: 'bestmove', bestMove: 'e2e4', ponder: 'e7e5' })
    expect(parseUciLine('bestmove d1d8')).toEqual({ type: 'bestmove', bestMove: 'd1d8' })
  })

  it('maps bestmove (none) to null', () => {
    expect(parseUciLine('bestmove (none)')).toEqual({ type: 'bestmove', bestMove: null })
  })
})

describe('LineTracker on captured Stockfish 19 transcripts', () => {
  it('start position, MultiPV 3, movetime 2000: keeps the last exact line per slot', () => {
    const { tracker, best } = replay(fixture('sf19-startpos-multipv3-movetime2000.txt'), 3)
    expect(best).toEqual({ bestMove: 'e2e4', ponder: 'e7e5' })
    const lines = tracker.lines()
    expect(lines.map((l) => l.multipv)).toEqual([1, 2, 3])
    expect(tracker.depth).toBe(22)
    expect(lines[0].pv[0]).toBe('e2e4')
    expect(lines[0].score).toEqual({ type: 'cp', value: 28 })
    // The final multipv 2 line is an upperbound with a 2-move PV: ignored, so
    // slot 2 keeps the depth-21 exact line.
    expect(lines[1].depth).toBe(21)
    expect(lines[1].pv[0]).toBe('d2d4')
    expect(lines[1].pv.length).toBeGreaterThan(2)
    // Slot 3 stopped at depth 21 when time ran out.
    expect(lines[2].depth).toBe(21)
    expect(tracker.nodes).toBe(2126708)
    expect(tracker.timeMs).toBe(2000)
  })

  it('mate in 1', () => {
    const { tracker, best } = replay(fixture('sf19-mate-in-1-multipv3.txt'), 3)
    expect(best?.bestMove).toBe('d1d8')
    expect(tracker.lines()[0].score).toEqual({ type: 'mate', value: 1 })
    expect(tracker.lines()[1].score.type).toBe('cp')
  })

  it('getting mated (-M) with a single legal move yields one line', () => {
    const { tracker, best } = replay(fixture('sf19-mated-in-2.txt'), 2)
    expect(best).toEqual({ bestMove: 'a1a2', ponder: 'h1d1' })
    expect(tracker.lines()).toHaveLength(1)
    expect(tracker.lines()[0].score).toEqual({ type: 'mate', value: -2 })
  })

  it('checkmate and stalemate: depth 0 score, no lines, bestmove (none)', () => {
    const lines = fixture('sf19-checkmate-checkmate-stalemate.txt')
    const searches: string[][] = []
    let currentSearch: string[] = []
    for (const line of lines) {
      currentSearch.push(line)
      if (line.startsWith('bestmove')) {
        searches.push(currentSearch)
        currentSearch = []
      }
    }
    expect(searches).toHaveLength(3)
    const [mate1, mate2, stalemate] = searches.map((s) => replay(s, 1))
    expect(mate1.best?.bestMove).toBeNull()
    expect(mate1.tracker.terminalScore).toEqual({ type: 'mate', value: 0 })
    expect(mate1.tracker.lines()).toEqual([])
    expect(mate2.tracker.terminalScore).toEqual({ type: 'mate', value: 0 })
    expect(stalemate.tracker.terminalScore).toEqual({ type: 'cp', value: 0 })
    expect(stalemate.best?.bestMove).toBeNull()
  })

  it('ignores lines for slots above the requested MultiPV', () => {
    const tracker = new LineTracker(1)
    expect(tracker.push(parseInfo('info depth 5 multipv 2 score cp 5 pv d2d4'))).toBe(false)
    expect(tracker.lines()).toEqual([])
  })
})
