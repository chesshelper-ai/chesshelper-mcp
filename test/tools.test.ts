/**
 * The five tools through a real MCP client, in-process (InMemoryTransport).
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
  it('lists the five tools with input and output schemas', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'analyze_position',
      'board_svg',
      'legal_moves',
      'opening_lookup',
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

describe('legal_moves', () => {
  it('lists the 20 opening moves in SAN and UCI', async () => {
    const r = await call('legal_moves', { fen: START })
    expect(r.structuredContent?.count).toBe(20)
    expect(r.structuredContent?.san).toContain('Nf3')
    expect(r.structuredContent?.uci).toContain('g1f3')
    expect(r.structuredContent?.san.indexOf('Nf3')).toBe(r.structuredContent?.uci.indexOf('g1f3'))
    expect(r.structuredContent).toMatchObject({ in_check: false, checkmate: false, stalemate: false, game_over: false })
  })

  it('flags checkmate', async () => {
    const r = await call('legal_moves', { fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' })
    expect(r.structuredContent).toMatchObject({ count: 0, in_check: true, checkmate: true, game_over: true })
    expect(r.content[0].text).toMatch(/checkmate/)
  })

  it('flags stalemate', async () => {
    const r = await call('legal_moves', { fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' })
    expect(r.structuredContent).toMatchObject({ count: 0, stalemate: true, checkmate: false, game_over: true })
  })

  it('lists promotions and castling in UCI', async () => {
    const r = await call('legal_moves', { fen: '4k3/1P6/8/8/8/8/8/R3K2R w KQ - 0 1' })
    expect(r.structuredContent?.uci).toEqual(expect.arrayContaining(['b7b8q', 'b7b8n', 'e1g1', 'e1c1']))
    expect(r.structuredContent?.san).toEqual(expect.arrayContaining(['b8=Q+', 'O-O', 'O-O-O']))
  })

  it('returns a tool error for an invalid FEN', async () => {
    const r = await call('legal_moves', { fen: '8/8/8/8/8/8/8/8 w - - 0 1' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/king_count/)
  })
})

describe('opening_lookup', () => {
  it('names the Sicilian from moves', async () => {
    const r = await call('opening_lookup', { moves: '1. e4 c5' })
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
    const r = await call('opening_lookup', { fen: START })
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toMatchObject({ found: false, source: expect.stringContaining('CC0') })
  })

  it('needs exactly one of fen and moves', async () => {
    expect((await call('opening_lookup', {})).isError).toBe(true)
    expect((await call('opening_lookup', { fen: START, moves: 'e4' })).isError).toBe(true)
  })
})

describe('board_svg', () => {
  it('returns SVG markup in text and structured content', async () => {
    const r = await call('board_svg', { fen: START, arrows: ['e2e4'], orientation: 'black', size: 320 })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="320" height="320"/)
    expect(r.structuredContent).toMatchObject({ size: 320, orientation: 'black' })
    expect(r.structuredContent?.svg).toBe(r.content[0].text)
  })

  it('accepts a bare placement field and illegal positions', async () => {
    const r = await call('board_svg', { fen: '8/8/8/8/8/8/8/8' })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).not.toContain('viewBox="0 0 45 45"')
  })

  it('rejects bad arrows and placements', async () => {
    expect((await call('board_svg', { fen: START, arrows: ['e2-e4'] })).isError).toBe(true)
    expect((await call('board_svg', { fen: START, arrows: ['e2e2'] })).isError).toBe(true)
    expect((await call('board_svg', { fen: 'rnbqkbnr/ppp/8 w - - 0 1' })).isError).toBe(true)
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
