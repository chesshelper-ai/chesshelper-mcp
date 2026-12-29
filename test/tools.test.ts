/**
 * The tools, prompts and resources through a real MCP client, in-process (InMemoryTransport).
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shutdownEngine } from '../src/engine/analyze.js'
import { createServer } from '../src/server.js'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

type Result = {
  content: Array<{ type: string; text?: string }>
  structuredContent?: Record<string, any>
  isError?: boolean
}

let client: Client

async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  return (await client.callTool({ name, arguments: args })) as Result
}

beforeAll(async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await createServer().connect(serverTransport)
  client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(clientTransport)
})

afterAll(async () => {
  await client.close()
  shutdownEngine()
})

describe('tools/list', () => {
  it('lists the seven tools with input and output schemas', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'analyze_position',
      'draw_board',
      'list_legal_moves',
      'lookup_opening',
      'play_moves',
      'review_game',
      'validate_fen',
    ])
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.outputSchema?.type).toBe('object')
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool.description?.length).toBeGreaterThan(40)
    }
    const analyze = tools.find((t) => t.name === 'analyze_position')!
    expect(analyze.inputSchema.required).toEqual(['fen'])
    expect(analyze.description).toMatch(/breaks Chess\.com and Lichess rules/)
  })

  it('identifies itself and gives instructions', () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'chesshelper-mcp', title: 'ChessHelper' })
    expect(client.getInstructions()).toMatch(/no network access/)
  })
})

describe('validate_fen', () => {
  it('accepts and normalizes a valid FEN', async () => {
    const r = await call('validate_fen', { fen: 'r3k2r/8/8/8/8/8/8/4K2R w KQkq - 0 1' })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({
      valid: true,
      code: 'ok',
      normalized_fen: 'r3k2r/8/8/8/8/8/8/4K2R w Kkq - 0 1',
      side_to_move: 'white',
      in_check: false,
    })
    expect(r.structuredContent?.notes[0]).toMatch(/Castling rights "KQkq" became "Kkq"/)
  })

  it.each([
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -  0', 'fen_fields'],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQkq - 0 1', 'fen_placement'],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1', 'fen_active_color'],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w QK - 0 1', 'fen_castling'],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e4 0 1', 'fen_en_passant'],
    ['rnbqqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQQBNR w - - 0 1', 'king_count'],
    ['rnbqkbnP/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBNR w - - 0 1', 'pawn_back_rank'],
    ['4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', 'idle_king_in_check'],
    ['', 'fen_fields'],
  ])('rejects %j with code %s', async (fen, code) => {
    const r = await call('validate_fen', { fen })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({ valid: false, code })
    expect(r.content[0].text).toContain(`[${code}]`)
  })
})

describe('list_legal_moves', () => {
  it('lists the 20 opening moves in SAN and UCI', async () => {
    const r = await call('list_legal_moves', { fen: START })
    expect(r.structuredContent?.count).toBe(20)
    expect(r.structuredContent?.san).toContain('Nf3')
    expect(r.structuredContent?.uci).toContain('g1f3')
    expect(r.structuredContent?.san.indexOf('Nf3')).toBe(r.structuredContent?.uci.indexOf('g1f3'))
    expect(r.structuredContent).toMatchObject({ in_check: false, checkmate: false, stalemate: false, game_over: false })
  })

  it('flags checkmate', async () => {
    const r = await call('list_legal_moves', { fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' })
    expect(r.structuredContent).toMatchObject({ count: 0, in_check: true, checkmate: true, game_over: true })
    expect(r.content[0].text).toMatch(/checkmate/)
  })

  it('flags stalemate', async () => {
    const r = await call('list_legal_moves', { fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' })
    expect(r.structuredContent).toMatchObject({ count: 0, stalemate: true, checkmate: false, game_over: true })
  })

  it('lists promotions and castling in UCI', async () => {
    const r = await call('list_legal_moves', { fen: '4k3/1P6/8/8/8/8/8/R3K2R w KQ - 0 1' })
    expect(r.structuredContent?.uci).toEqual(expect.arrayContaining(['b7b8q', 'b7b8n', 'e1g1', 'e1c1']))
    expect(r.structuredContent?.san).toEqual(expect.arrayContaining(['b8=Q+', 'O-O', 'O-O-O']))
  })

  it('returns a tool error for an invalid FEN', async () => {
    const r = await call('list_legal_moves', { fen: '8/8/8/8/8/8/8/8 w - - 0 1' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/king_count/)
  })
})

describe('lookup_opening', () => {
  it('names the Sicilian from moves', async () => {
    const r = await call('lookup_opening', { moves: '1. e4 c5' })
    expect(r.structuredContent).toMatchObject({
      found: true,
      eco: 'B20',
      name: 'Sicilian Defense',
      guide_url: 'https://chesshelper.ai/openings/sicilian-defense',
      matched_plies: 2,
      total_plies: 2,
    })
    expect(r.content[0].text).toContain('Guide: https://chesshelper.ai/openings/sicilian-defense')
  })

  it('reports the starting position as not found', async () => {
    const r = await call('lookup_opening', { fen: START })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({ found: false, source: expect.stringContaining('CC0') })
  })

  it('needs exactly one of fen and moves', async () => {
    expect((await call('lookup_opening', {})).isError).toBe(true)
    expect((await call('lookup_opening', { fen: START, moves: 'e4' })).isError).toBe(true)
  })
})

describe('draw_board', () => {
  it('returns SVG markup in text and structured content', async () => {
    const r = await call('draw_board', { fen: START, arrows: ['e2e4'], orientation: 'black', size: 320 })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="320" height="320"/)
    expect(r.structuredContent).toMatchObject({ size: 320, orientation: 'black' })
    expect(r.structuredContent?.svg).toBe(r.content[0].text)
  })

  it('accepts a bare placement field and illegal positions', async () => {
    const r = await call('draw_board', { fen: '8/8/8/8/8/8/8/8' })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).not.toContain('viewBox="0 0 45 45"')
  })

  it('rejects bad arrows and placements', async () => {
    expect((await call('draw_board', { fen: START, arrows: ['e2-e4'] })).isError).toBe(true)
    expect((await call('draw_board', { fen: START, arrows: ['e2e2'] })).isError).toBe(true)
    expect((await call('draw_board', { fen: 'rnbqkbnr/ppp/8 w - - 0 1' })).isError).toBe(true)
  })
})

describe('analyze_position', () => {
  it('finds Rd8# through the tool interface', async () => {
    const r = await call('analyze_position', { fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1' })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({
      best_move: { uci: 'd1d8', san: 'Rd8#' },
      evaluation: { mate: 1, text: '#1' },
      side_to_move: 'white',
      stopped_by_time_limit: false,
    })
    expect(r.content[0].text).toContain('Best move: Rd8# (d1d8)')
  })

  it('serializes concurrent calls and gives each its own answer', async () => {
    const fens = [
      '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
      '3r2k1/8/8/8/8/8/5PPP/6K1 b - - 0 1',
      'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3',
    ]
    const results = await Promise.all(fens.map((fen) => call('analyze_position', { fen, depth: 10 })))
    expect(results.map((r) => r.structuredContent?.best_move?.san)).toEqual(['Rd8#', 'Rd1#', 'Qxf7#'])
    expect(results.map((r) => r.structuredContent?.fen)).toEqual(fens)
  })

  it('rejects out-of-range limits through the input schema', async () => {
    const r = await call('analyze_position', { fen: START, depth: 31 })
    expect(r.isError).toBe(true)
    const r2 = await call('analyze_position', { fen: START, movetime_ms: 20_000 })
    expect(r2.isError).toBe(true)
    const r3 = await call('analyze_position', { fen: START, multipv: 6 })
    expect(r3.isError).toBe(true)
  })

  it('returns a tool error with the code for an illegal position', async () => {
    const r = await call('analyze_position', { fen: '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/^Error \[idle_king_in_check\]/)
  })
})

describe('play_moves', () => {
  it('plays moves from the start and returns the position', async () => {
    const r = await call('play_moves', { moves: '1. e4 e5 2. Nf3' })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({
      start_fen: START,
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      san: ['e4', 'e5', 'Nf3'],
      uci: ['e2e4', 'e7e5', 'g1f3'],
      moves_text: '1. e4 e5 2. Nf3',
      side_to_move: 'black',
      in_check: false,
      ending: null,
    })
    expect(r.structuredContent).not.toHaveProperty('positions')
    expect(r.content[0].text).toContain('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2')
  })

  it('continues from a position, and gives every position on request', async () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    const r = await call('play_moves', { fen, moves: 'Qh5 Nc6 Bc4 Nf6 Qxf7#', include_positions: true })
    expect(r.structuredContent).toMatchObject({ ending: 'checkmate', in_check: true, moves_text: '2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#' })
    expect(r.structuredContent?.positions).toHaveLength(5)
    expect(r.structuredContent?.positions[4]).toEqual({ move: '4. Qxf7#', fen: r.structuredContent?.fen })
    expect(r.content[0].text).toMatch(/checkmate/i)
  })

  it('names the illegal move and what was possible instead', async () => {
    const r = await call('play_moves', { moves: '1. e4 e5 2. Ke3' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/^Error \[illegal_move\].*"Ke3".*Legal moves there:.*Ke2/)
  })
})

describe('review_game', () => {
  const FOOLS_MATE = '[White "Ann"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'

  it('finds the losing move and reports progress', async () => {
    const progress: number[] = []
    const r = (await client.callTool({ name: 'review_game', arguments: { pgn: FOOLS_MATE } }, undefined, {
      onprogress: (p) => void progress.push(p.progress),
    })) as Result
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({
      players: { white: 'Ann', black: 'Bob' },
      result: '0-1',
      ending: 'checkmate',
      biggest_mistake: '2. g4',
      white: { moves: 2 },
      black: { moves: 2, blunders: 0 },
      notes: [],
    })
    expect(r.content[0].text).toMatch(/2\. g4: blunder, .* to #-1\. Better: 2\. /)
    expect(progress).toEqual([1, 2, 3, 4, 5])
  })

  it('takes the player, the depth and the number of moments', async () => {
    const r = await call('review_game', { pgn: FOOLS_MATE, player: 'black', depth: 10, max_key_moments: 1 })
    expect(r.structuredContent?.key_moments).toEqual([])
    expect(r.structuredContent?.lowest_depth).toBe(10)
  })

  it('explains what is wrong with a game', async () => {
    expect((await call('review_game', { pgn: 'hello world' })).content[0].text).toMatch(/^Error \[illegal_move\]/)
    expect((await call('review_game', { pgn: '[Event "x"]' })).content[0].text).toMatch(/^Error \[no_moves\]/)
    expect((await call('review_game', { pgn: FOOLS_MATE, max_seconds: 500 })).isError).toBe(true)
  })

  it('is for finished games, and says so', async () => {
    const { tools } = await client.listTools()
    expect(tools.find((t) => t.name === 'review_game')?.description).toMatch(/finished game.*breaks Chess\.com and Lichess rules/s)
  })
})

describe('prompts', () => {
  const text = async (name: string, args: Record<string, string>) => {
    const { messages } = await client.getPrompt({ name, arguments: args })
    expect(messages).toHaveLength(1)
    const [{ role, content }] = messages
    if (role !== 'user' || content.type !== 'text') throw new Error('expected one user text')
    return content.text
  }

  it('offers three, each naming only tools that exist', async () => {
    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name).sort()).toEqual(['explain_position', 'learn_opening', 'review_my_game'])
    const tools = new Set((await client.listTools()).tools.map((t) => t.name))
    for (const t of [await text('review_my_game', { pgn: '1. e4' }), await text('explain_position', { fen: START }), await text('learn_opening', { opening: 'Caro-Kann' })]) {
      const named = t.match(/\b[a-z]+(_[a-z]+)+\b/g) ?? []
      expect(named.length).toBeGreaterThan(0)
      for (const n of named) expect(tools).toContain(n)
    }
  })

  it('fills in what the user gives', async () => {
    const t = await text('review_my_game', { pgn: '1. e4 e5 1-0', player: 'black' })
    expect(t).toContain('1. e4 e5 1-0')
    expect(t).toMatch(/I played black/i)
    expect(await text('review_my_game', { pgn: '1. e4 e5 1-0' })).not.toMatch(/I played/)
    expect(await text('explain_position', { fen: START })).toContain(START)
    expect(await text('learn_opening', { opening: 'Caro-Kann' })).toContain('Caro-Kann')
  })
})

describe('resources', () => {
  const read = async (uri: string) => {
    const { contents } = await client.readResource({ uri })
    const [c] = contents
    if (!('text' in c)) throw new Error('expected text')
    return { ...c, json: JSON.parse(c.text as string) }
  }

  it('lists the opening families with their codes and guides', async () => {
    const { resources } = await client.listResources()
    expect(resources.map((r) => r.uri)).toEqual(['chess://openings'])
    const { json, mimeType } = await read('chess://openings')
    expect(mimeType).toBe('application/json')
    expect(json.positions).toBeGreaterThan(3500)
    const sicilian = json.families.find((f: { name: string }) => f.name === 'Sicilian Defense')
    expect(sicilian).toMatchObject({ first_eco: 'B20', last_eco: 'B99', guide_url: 'https://chesshelper.ai/openings/sicilian-defense' })
    expect(json.families.reduce((n: number, f: { lines: number }) => n + f.lines, 0)).toBe(json.positions)
  })

  it('gives all named lines of one ECO code', async () => {
    const { resourceTemplates } = await client.listResourceTemplates()
    expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual(['chess://openings/{eco}'])
    const { json } = await read('chess://openings/c50')
    expect(json.eco).toBe('C50')
    expect(json.openings.length).toBeGreaterThan(5)
    expect(json.openings[0]).toMatchObject({ eco: 'C50', name: expect.any(String), pgn: expect.stringMatching(/^1\. /) })
    await expect(client.readResource({ uri: 'chess://openings/Z99' })).rejects.toThrow(/A00 to E99/)
  })
})
