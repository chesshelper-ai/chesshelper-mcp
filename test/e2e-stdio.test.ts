/**
 * End to end: starts the built server (`node dist/index.js`, what `npx
 * chesshelper-mcp` runs) and talks to it over stdio with the MCP SDK client.
 * `npm test` builds first (pretest).
 */
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url))

let client: Client
let transport: StdioClientTransport
const stderr: string[] = []

beforeAll(async () => {
  transport = new StdioClientTransport({ command: process.execPath, args: [ENTRY], stderr: 'pipe' })
  transport.stderr?.on('data', (chunk) => stderr.push(String(chunk)))
  client = new Client({ name: 'e2e', version: '0.0.0' })
  await client.connect(transport)
})

afterAll(async () => {
  await client.close()
})

describe('stdio server (dist/index.js)', () => {
  it('lists the tools', async () => {
    const { tools } = await client.listTools()
    expect(tools).toHaveLength(7)
  })

  it('analyzes with the bundled engine', async () => {
    const r = (await client.callTool({
      name: 'analyze_position',
      arguments: { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 18 },
    })) as { structuredContent?: any; isError?: boolean }
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent.depth).toBeGreaterThanOrEqual(18)
    expect(r.structuredContent.engine).toMatch(/^Stockfish 19 Lite WASM \(bundled/)
    expect(['e2e4', 'd2d4', 'g1f3', 'c2c4', 'e2e3', 'g2g3']).toContain(r.structuredContent.best_move.uci)
  })

  it('runs the other tools over stdio', async () => {
    const opening = (await client.callTool({ name: 'lookup_opening', arguments: { moves: 'e4 c6' } })) as any
    expect(opening.structuredContent.name).toBe('Caro-Kann Defense')
    const svg = (await client.callTool({ name: 'draw_board', arguments: { fen: '8/8/8/8/8/8/8/K6k' } })) as any
    expect(svg.content[0].text).toMatch(/^<svg/)
  })

  it('reviews a game over stdio', async () => {
    const r = (await client.callTool({ name: 'review_game', arguments: { pgn: '1. f3 e5 2. g4 Qh4# 0-1' } })) as any
    expect(r.structuredContent.biggest_mistake).toBe('2. g4')
  })

  it('keeps engine output out of the protocol stream and stderr', () => {
    // A stray line on stdout would have broken the JSON-RPC stream above; the
    // engine's own output must never reach the server's stderr either.
    expect(stderr.join('')).not.toMatch(/bestmove|uciok|info depth/)
  })

  it('exits and stops the engine when the client disconnects', async () => {
    const pid = transport.pid
    expect(pid).toBeTypeOf('number')
    await client.close()
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(() => process.kill(pid!, 0)).toThrow()
  })
})
