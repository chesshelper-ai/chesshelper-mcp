import { describe, expect, it } from 'vitest'
import { parseGame } from '../src/chess/game.js'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const sans = (text: string, fen?: string) => {
  const g = parseGame(text, fen)
  if (!g.ok) throw new Error(`${g.code}: ${g.message}`)
  return g.moves.map((m) => m.san).join(' ')
}

describe('reading games as people paste them', () => {
  it.each([
    ['plain moves', '1. e4 e5 2. Nf3 Nc6', 'e4 e5 Nf3 Nc6'],
    ['no numbers', 'e4 e5 Nf3', 'e4 e5 Nf3'],
    ['glued numbers and a result', '1.e4 e5 2.Nf3 1-0', 'e4 e5 Nf3'],
    ['UCI moves', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1g1', 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O'],
    ['zeros for castling', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0', 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O'],
    ['figurines', '1. e4 e5 2. ♘f3 ♞c6', 'e4 e5 Nf3 Nc6'],
    ['Lichess clocks, evaluations, signs and variations', '[Event "x"]\n\n1. e4 { [%eval 0.18] [%clk 0:05:00] } 1... e5 2. Nf3 2... Nc6 3. Bc4 Nd4?? { Blunder. } (3... Nf6 4. d3 (4. Ng5 d5)) 4. Nxe5?! Qg5 1-0', 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5'],
    ['Chess.com clocks', '[Event "Live Chess"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:09:58.3]} 1... e5 {[%clk 0:09:59.1]} 2. g4 {[%clk 0:09:55]} 2... Qh4# {[%clk 0:09:57.9]} 0-1', 'f3 e5 g4 Qh4#'],
    ['Windows line endings', '[Event "x"]\r\n[Result "*"]\r\n\r\n1. e4 e5 *\r\n', 'e4 e5'],
  ])('%s', (_, text, expected) => expect(sans(text)).toBe(expected))

  it('keeps the headers, the result and every position', () => {
    const g = parseGame('[White "Ann"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 1-0')
    if (!g.ok) throw new Error(g.message)
    expect(g).toMatchObject({ headers: { White: 'Ann', Black: 'Bob' }, result: '1-0', startFen: START, notes: [] })
    expect(g.moves[1]).toMatchObject({ san: 'e5', uci: 'e7e5', color: 'b', label: '1... e5' })
    expect(g.moves[1].before).toBe(g.moves[0].after)
    expect(g.finalFen).toBe(g.moves[1].after)
  })

  it('starts from the FEN header or from a given position', () => {
    const study = '[SetUp "1"]\n[FEN "8/P6k/8/8/8/8/6p1/K7 b - - 3 41"]\n\n41... g1=Q+ 42. Kb2'
    expect(sans(study)).toBe('g1=Q+ Kb2')
    expect(sans('g1=Q+ Kb2', '8/P6k/8/8/8/8/6p1/K7 b - - 3 41')).toBe('g1=Q+ Kb2')
    const g = parseGame(study)
    expect(g.ok && g.moves[0].label).toBe('41... g1=Q+')
  })

  it('takes the first of several games and says so', () => {
    const g = parseGame('[Event "One"]\n\n1. e4 e5 1-0\n\n[Event "Two"]\n\n1. d4 d5 0-1')
    expect(g.ok && g.moves.map((m) => m.san)).toEqual(['e4', 'e5'])
    expect(g.ok && g.notes.join()).toMatch(/2 games.*first/)
  })

  it.each([
    ['an illegal move', '1. e4 e5 2. Ke3', 'illegal_move', /"Ke3", move 2 for White.*after: e4 e5/],
    ['text that is no game', 'hello world', 'illegal_move', /"hello"/],
    ['nothing', '   ', 'no_moves', /no moves/i],
    ['headers only', '[Event "x"]\n[Result "*"]', 'no_moves', /no moves/i],
    ['another variant', '[Variant "Crazyhouse"]\n\n1. e4 e5', 'unsupported_variant', /Crazyhouse/],
    ['a broken FEN header', '[SetUp "1"]\n[FEN "8/8 w - - 0 1"]\n\n1. e4', 'fen_placement', /FEN/],
  ])('explains %s', (_, text, code, message) => {
    const g = parseGame(text)
    expect(g).toMatchObject({ ok: false, code })
    expect(!g.ok && g.message).toMatch(message)
  })

  it('refuses a game that is too long', () => {
    const shuffle = Array.from({ length: 160 }, () => 'Nf3 Nf6 Ng1 Ng8').join(' ')
    expect(parseGame(shuffle)).toMatchObject({ ok: false, code: 'too_many_moves' })
  })

  it('knows how a game ended on the board', () => {
    const end = (t: string, fen?: string) => { const g = parseGame(t, fen); return g.ok && g.ending }
    expect(end('f3 e5 g4 Qh4#')).toBe('checkmate')
    expect(end('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8')).toBe('threefold_repetition')
    expect(end('Kxe7', '4k3/4p3/3K4/8/8/8/8/8 w - - 0 1')).toBe(false)
    expect(end('Kxd5', '7k/8/8/3p4/4K3/8/8/8 w - - 0 1')).toBe('insufficient_material')
    expect(end('Qf7', '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1')).toBe('stalemate')
    expect(end('e4 e5')).toBe(null)
  })
})
