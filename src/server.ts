/**
 * The ChessHelper MCP server: five read-only chess tools that run locally.
 */
import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { assembleSvgDocument, placementToPieces } from './board/svg.js'
import { DEFAULT_CONFIG, type Arrow } from './board/types.js'
import { getPiecePlacement } from './chess/fen-core.js'
import { parsePosition, sideToMove } from './chess/position.js'
import { isUciMove } from './chess/uci.js'
import {
  AnalysisError,
  analyzePosition,
  DEFAULT_DEPTH,
  formatAnalysis,
  MAX_DEPTH,
  MAX_MOVETIME_MS,
  MAX_MULTIPV,
} from './engine/analyze.js'
import { lookupFen, lookupMoves, OPENINGS_SOURCE } from './openings/openings.js'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

export const WEB_CALCULATOR_URL = 'https://chesshelper.ai/tools/chess-move-calculator'

const FAIR_PLAY =
  'For analysis and study: using engine help in games against other people breaks Chess.com and Lichess rules.'

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

const fenInput = z
  .string()
  .max(200)
  .describe(
    'Position in FEN, e.g. "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1". ' +
      'The halfmove and fullmove counters may be left out.'
  )

const side = z.enum(['white', 'black'])

const evaluationSchema = z.object({
  cp: z.number().int().optional().describe("Centipawns from White's point of view; positive favors White."),
  mate: z
    .number()
    .int()
    .optional()
    .describe('Moves to mate: positive = White mates, negative = Black mates, 0 = already checkmate.'),
  text: z.string().describe('"+0.31", "-1.20", "#3" (White mates in 3), "#-2" (Black mates in 2).'),
  white_win_chance: z.number().describe("White's winning chances in percent (Lichess formula)."),
})

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

function ok(text: string, structured: object): ToolResult {
  return { content: [{ type: 'text', text }], structuredContent: structured as Record<string, unknown> }
}

function fail(code: string, message: string): ToolResult {
  return { content: [{ type: 'text', text: `Error [${code}]: ${message}` }], isError: true }
}

export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: 'chesshelper-mcp',
      title: 'ChessHelper',
      version: pkg.version,
      websiteUrl: WEB_CALCULATOR_URL,
    },
    {
      instructions:
        'Chess tools that run locally with no network access: Stockfish 19 analysis (analyze_position), ' +
        'FEN validation (validate_fen), legal moves (legal_moves), opening names from the lichess ' +
        'chess-openings dataset (opening_lookup) and SVG board diagrams (board_svg). Positions are FEN ' +
        "strings; evaluations are from White's point of view. " +
        FAIR_PLAY,
    }
  )

  server.registerTool(
    'analyze_position',
    {
      title: 'Analyze a chess position with Stockfish 19',
      description:
        'Runs Stockfish 19 locally on a FEN position and returns the best move (UCI and SAN), the ' +
        "evaluation from White's point of view (centipawns or mate), the top lines in SAN and the depth " +
        `reached. Default depth ${DEFAULT_DEPTH}, which usually takes a second or two. ` +
        FAIR_PLAY,
      inputSchema: {
        fen: fenInput,
        depth: z
          .number()
          .int()
          .min(1)
          .max(MAX_DEPTH)
          .optional()
          .describe(`Search depth in plies (default ${DEFAULT_DEPTH}, max ${MAX_DEPTH}). Higher is stronger and slower.`),
        movetime_ms: z
          .number()
          .int()
          .min(50)
          .max(MAX_MOVETIME_MS)
          .optional()
          .describe(
            `Search time in milliseconds (max ${MAX_MOVETIME_MS}). Alone, it replaces the default depth; ` +
              'with depth, the search stops at whichever limit comes first.'
          ),
        multipv: z
          .number()
          .int()
          .min(1)
          .max(MAX_MULTIPV)
          .optional()
          .describe(`Number of best lines to return (1-${MAX_MULTIPV}, default 1).`),
      },
      outputSchema: {
        fen: z.string().describe('The normalized FEN that was searched.'),
        side_to_move: side,
        best_move: z.object({ uci: z.string(), san: z.string() }).nullable(),
        evaluation: evaluationSchema,
        lines: z.array(
          z.object({
            rank: z.number().int(),
            evaluation: evaluationSchema,
            depth: z.number().int(),
            san: z.array(z.string()),
            uci: z.array(z.string()),
            text: z.string().describe('Numbered SAN, e.g. "1. e4 e5 2. Nf3".'),
          })
        ),
        depth: z.number().int(),
        nodes: z.number().int(),
        time_ms: z.number().int(),
        game_over: z.enum(['checkmate', 'stalemate']).optional(),
        stopped_by_time_limit: z.boolean(),
        engine: z.string(),
        notes: z.array(z.string()),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      try {
        const result = await analyzePosition(args)
        return ok(formatAnalysis(result), result)
      } catch (err) {
        if (err instanceof AnalysisError) return fail(err.code, err.message)
        throw err
      }
    }
  )

  server.registerTool(
    'validate_fen',
    {
      title: 'Validate a FEN',
      description:
        'Checks that a FEN is well formed and describes a position a chess engine can search (one king ' +
        'each, no pawns on the back rank, side not to move is not in check, ...). Returns a stable error ' +
        'code and message, or the normalized FEN: impossible castling rights and unusable en passant ' +
        'squares removed, as Stockfish 19 treats them.',
      inputSchema: { fen: fenInput },
      outputSchema: {
        valid: z.boolean(),
        code: z
          .string()
          .describe(
            '"ok", or why the FEN is invalid: fen_fields, fen_placement, fen_active_color, fen_castling, ' +
              'fen_en_passant, fen_halfmove, fen_fullmove, king_count, pawn_back_rank, too_many_pieces, ' +
              'too_many_majors, halfmove_range, fullmove_range, idle_king_in_check, fen_rejected.'
          ),
        message: z.string(),
        normalized_fen: z.string().optional(),
        side_to_move: side.optional(),
        in_check: z.boolean().optional(),
        legal_move_count: z.number().int().optional(),
        notes: z.array(z.string()),
      },
      annotations: READ_ONLY,
    },
    async ({ fen }) => {
      const position = parsePosition(fen)
      if (!position.ok) {
        const result = { valid: false, code: position.code, message: position.message, notes: [] as string[] }
        return ok(`Invalid FEN [${position.code}]: ${position.message}`, result)
      }
      const { chess, notes } = position
      const legal = chess.moves().length
      const toMove = sideToMove(position.fen)
      const status = chess.isCheckmate()
        ? `${toMove} is checkmated`
        : chess.isStalemate()
          ? `${toMove} is stalemated`
          : `${toMove} to move${chess.inCheck() ? ' (in check)' : ''}, ${legal} legal moves`
      const result = {
        valid: true,
        code: 'ok',
        message: `Valid FEN: ${status}.`,
        normalized_fen: position.fen,
        side_to_move: toMove,
        in_check: chess.inCheck(),
        legal_move_count: legal,
        notes,
      }
      const text = [result.message, `Normalized FEN: ${position.fen}`, ...notes.map((n) => `Note: ${n}`)].join('\n')
      return ok(text, result)
    }
  )

  server.registerTool(
    'legal_moves',
    {
      title: 'List legal moves',
      description:
        'Lists every legal move in a FEN position in SAN and UCI, with check, checkmate, stalemate and ' +
        'draw flags.',
      inputSchema: { fen: fenInput },
      outputSchema: {
        fen: z.string(),
        side_to_move: side,
        count: z.number().int(),
        san: z.array(z.string()),
        uci: z.array(z.string()).describe('Same order as san.'),
        in_check: z.boolean(),
        checkmate: z.boolean(),
        stalemate: z.boolean(),
        insufficient_material: z.boolean(),
        fifty_move_rule: z.boolean().describe('The halfmove clock has reached 100 (a draw can be claimed).'),
        game_over: z.boolean(),
      },
      annotations: READ_ONLY,
    },
    async ({ fen }) => {
      const position = parsePosition(fen)
      if (!position.ok) return fail(position.code, position.message)
      const { chess } = position
      const moves = chess.moves({ verbose: true })
      const result = {
        fen: position.fen,
        side_to_move: sideToMove(position.fen),
        count: moves.length,
        san: moves.map((m) => m.san),
        uci: moves.map((m) => m.lan),
        in_check: chess.inCheck(),
        checkmate: chess.isCheckmate(),
        stalemate: chess.isStalemate(),
        insufficient_material: chess.isInsufficientMaterial(),
        fifty_move_rule: chess.isDrawByFiftyMoves(),
        game_over: moves.length === 0 || chess.isInsufficientMaterial() || chess.isDrawByFiftyMoves(),
      }
      const flags = [
        result.checkmate && 'checkmate',
        result.stalemate && 'stalemate',
        !result.checkmate && result.in_check && 'in check',
        result.insufficient_material && 'insufficient material',
        result.fifty_move_rule && '50-move rule',
      ].filter(Boolean)
      const text =
        `${result.count} legal moves for ${result.side_to_move}${flags.length ? ` (${flags.join(', ')})` : ''}` +
        (moves.length ? `:\n${result.san.join(' ')}` : '.')
      return ok(text, result)
    }
  )

  server.registerTool(
    'opening_lookup',
    {
      title: 'Name the chess opening',
      description:
        'Names the opening (ECO code and name) for a FEN position or a move sequence, using the ' +
        'lichess-org/chess-openings dataset. Positions are matched exactly, so transpositions are ' +
        'recognized; for a move sequence the deepest named position along the moves is returned. Includes ' +
        "a link to chesshelper.ai's guide when one covers the opening. Give either fen or moves.",
      inputSchema: {
        fen: fenInput.optional(),
        moves: z
          .string()
          .max(4000)
          .optional()
          .describe('Moves from the starting position in SAN or UCI, e.g. "1. e4 c5 2. Nf3 d6" or "e2e4 c7c5".'),
      },
      outputSchema: {
        found: z.boolean(),
        eco: z.string().optional(),
        name: z.string().optional(),
        pgn: z.string().optional().describe("The dataset's move order for the named position."),
        guide_url: z.string().optional(),
        matched_plies: z.number().int().optional().describe('For moves: how many plies led to the named position.'),
        total_plies: z.number().int().optional(),
        fen: z.string().describe('The position looked up (for moves: the position after all of them).'),
        source: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ fen, moves }) => {
      const hasFen = fen !== undefined && fen.trim() !== ''
      const hasMoves = moves !== undefined && moves.trim() !== ''
      if (hasFen === hasMoves) return fail('invalid_input', 'Give exactly one of fen or moves.')

      let opening
      let extra: { matched_plies?: number; total_plies?: number } = {}
      let position: string
      if (hasFen) {
        const r = lookupFen(fen)
        if (!r.ok) return fail(r.code, r.message)
        opening = r.opening
        position = r.fen
      } else {
        const r = lookupMoves(moves as string)
        if (!r.ok) return fail(r.code, r.message)
        opening = r.opening
        position = r.fen
        extra = { matched_plies: r.matched_plies, total_plies: r.total_plies }
      }

      if (!opening) {
        const text = hasFen
          ? 'No named opening for this exact position. Opening names cover early positions; try the moves instead.'
          : 'No named opening for these moves.'
        return ok(text, { found: false, ...extra, fen: position, source: OPENINGS_SOURCE })
      }
      const result = { found: true, ...opening, ...extra, fen: position, source: OPENINGS_SOURCE }
      const lines = [`${opening.eco} ${opening.name}`, `Moves: ${opening.pgn}`]
      if (extra.total_plies !== undefined && extra.matched_plies !== extra.total_plies) {
        lines.push(`Named after ${extra.matched_plies} of ${extra.total_plies} plies; later moves leave the named lines.`)
      }
      if (opening.guide_url) lines.push(`Guide: ${opening.guide_url}`)
      return ok(lines.join('\n'), result)
    }
  )

  server.registerTool(
    'board_svg',
    {
      title: 'Draw a chess board as SVG',
      description:
        'Draws a FEN position as an SVG chess diagram (Cburnett pieces), optionally flipped and with move ' +
        'arrows. Only the piece placement field is required and the position does not need to be legal. ' +
        'The first arrow is cyan with its squares highlighted; further arrows are amber. Returns the SVG markup.',
      inputSchema: {
        fen: z.string().max(200).describe('A FEN, or just its piece placement field ("rnbqkbnr/pppppppp/8/...").'),
        orientation: side.optional().describe('Side at the bottom (default white).'),
        arrows: z
          .array(z.string())
          .max(10)
          .optional()
          .describe('Arrows as UCI moves, e.g. ["e2e4", "g8f6"]. They need not be legal moves.'),
        size: z.number().int().min(120).max(1600).optional().describe('Width and height in pixels (default 400).'),
        coordinates: z.boolean().optional().describe('Draw a-h and 1-8 labels (default true).'),
      },
      outputSchema: {
        svg: z.string(),
        size: z.number().int(),
        orientation: side,
      },
      annotations: READ_ONLY,
    },
    async ({ fen, orientation, arrows, size, coordinates }) => {
      const placement = getPiecePlacement(fen.trim().split(/\s+/)[0] ?? '')
      if (!placement) {
        return fail('fen_placement', 'Invalid piece placement: must have 8 ranks with 8 squares each')
      }
      const bad = (arrows ?? []).find((a) => !isUciMove(a.trim()) || a.trim().slice(0, 2) === a.trim().slice(2, 4))
      if (bad !== undefined) return fail('invalid_arrow', `Arrow "${bad}" is not a UCI move like "e2e4"`)

      const config = {
        ...DEFAULT_CONFIG,
        size: size ?? DEFAULT_CONFIG.size,
        orientation: orientation ?? 'white',
        showCoordinates: coordinates ?? true,
      }
      const arrowList: Arrow[] = (arrows ?? []).map((a, i) => ({
        from: a.trim().slice(0, 2),
        to: a.trim().slice(2, 4),
        color: i === 0 ? 'cyan' : 'amber',
        highlight: i === 0,
      }))
      const svg = assembleSvgDocument(placementToPieces(placement), arrowList, config, `Chess position ${placement}`)
      return ok(svg, { svg, size: config.size, orientation: config.orientation })
    }
  )

  return server
}
