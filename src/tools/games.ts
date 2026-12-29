/** play_moves and review_game: the tools that take a whole line of moves. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { MAX_GAME_PLIES, parseGame } from '../chess/game.js'
import { sideToMove } from '../chess/position.js'
import { formatMoveSequence } from '../chess/pv.js'
import {
  DEFAULT_KEY_MOMENTS,
  DEFAULT_REVIEW_DEPTH,
  DEFAULT_REVIEW_SECONDS,
  formatReview,
  MAX_KEY_MOMENTS,
  MAX_REVIEW_DEPTH,
  MAX_REVIEW_SECONDS,
  MIN_REVIEW_DEPTH,
  MIN_REVIEW_SECONDS,
  reviewGame,
} from '../review/review.js'
import { evaluationSchema, fail, FAIR_PLAY, fenInput, ok, READ_ONLY, side } from './shared.js'

/** Characters of a game, comments and clocks included. */
const MAX_GAME_CHARS = 100_000

const ending = z
  .enum(['checkmate', 'stalemate', 'insufficient_material', 'threefold_repetition', 'fifty_moves'])
  .nullable()
  .describe('How the game ended on the board; null if it did not (still open, resignation, time).')

const sideSummary = z.object({
  moves: z.number().int(),
  accuracy: z
    .number()
    .nullable()
    .describe('0-100, the average of the move accuracies (Lichess move formula). Lichess and Chess.com combine moves differently, so their number differs.'),
  best: z.number().int(),
  good: z.number().int(),
  inaccuracies: z.number().int(),
  mistakes: z.number().int(),
  blunders: z.number().int(),
})

export function registerGameTools(server: McpServer): void {
  server.registerTool(
    'play_moves',
    {
      title: 'Play moves on a board',
      description:
        'Plays a line of moves and returns the resulting position as FEN, with the moves in SAN and UCI and ' +
        'whether the game is over. Starts from the normal starting position or from a given FEN. Use it to turn ' +
        'moves into a FEN for the other tools, or to follow a variation. An illegal move is reported with the ' +
        'moves that were legal there.',
      inputSchema: {
        moves: z
          .string()
          .min(1)
          .max(MAX_GAME_CHARS)
          .describe(`Moves in SAN or UCI, e.g. "1. e4 e5 2. Nf3" or "e2e4 e7e5", or a PGN. At most ${MAX_GAME_PLIES} half-moves.`),
        fen: fenInput.optional().describe('Position to start from (default: the normal starting position).'),
        include_positions: z.boolean().optional().describe('Also return the FEN after every move (default false).'),
      },
      outputSchema: {
        fen: z.string().describe('The position after all moves.'),
        start_fen: z.string(),
        san: z.array(z.string()),
        uci: z.array(z.string()).describe('Same order as san.'),
        moves_text: z.string().describe('Numbered SAN, e.g. "1. e4 e5 2. Nf3".'),
        side_to_move: side,
        in_check: z.boolean(),
        ending,
        positions: z.array(z.object({ move: z.string(), fen: z.string() })).optional(),
        notes: z.array(z.string()),
      },
      annotations: READ_ONLY,
    },
    async ({ moves, fen, include_positions }) => {
      const game = parseGame(moves, fen)
      if (!game.ok) return fail(game.code, game.message)
      const san = game.moves.map((m) => m.san)
      const result = {
        fen: game.finalFen,
        start_fen: game.startFen,
        san,
        uci: game.moves.map((m) => m.uci),
        moves_text: formatMoveSequence(game.startFen, san),
        side_to_move: sideToMove(game.finalFen),
        in_check: /[+#]$/.test(san[san.length - 1]),
        ending: game.ending,
        ...(include_positions ? { positions: game.moves.map((m) => ({ move: m.label, fen: m.after })) } : {}),
        notes: game.notes,
      }
      const state = game.ending
        ? `Game over: ${game.ending.replace(/_/g, ' ')}.`
        : `${result.side_to_move === 'white' ? 'White' : 'Black'} to move${result.in_check ? ', in check' : ''}.`
      const lines = [`Position after ${result.moves_text}:`, result.fen, state]
      if (include_positions) lines.push('', ...game.moves.map((m) => `${m.label}: ${m.after}`))
      return ok([...lines, ...game.notes.map((n) => `Note: ${n}`)].join('\n'), result)
    }
  )

  server.registerTool(
    'review_game',
    {
      title: 'Review a finished chess game',
      description:
        'Goes through a finished game with Stockfish 19 running locally and finds the inaccuracies, mistakes and ' +
        'blunders that cost the most, each with the evaluation before and after and the better line. Also returns ' +
        'accuracy per player, the opening and the evaluation after every move. Takes a PGN (Lichess and Chess.com ' +
        `exports work) or just the moves. A 40-move game usually takes 5 to ${DEFAULT_REVIEW_SECONDS} seconds. ` +
        FAIR_PLAY,
      inputSchema: {
        pgn: z
          .string()
          .min(1)
          .max(MAX_GAME_CHARS)
          .describe('The game as PGN, or its moves in SAN or UCI. Only the first game and its main line are reviewed.'),
        fen: fenInput.optional().describe('Starting position, only if the game did not begin normally and has no FEN header.'),
        player: side.optional().describe("Return only this side's key moments (default: both sides)."),
        max_key_moments: z
          .number()
          .int()
          .min(1)
          .max(MAX_KEY_MOMENTS)
          .optional()
          .describe(`Most key moments to return, the costliest first choice (default ${DEFAULT_KEY_MOMENTS}).`),
        depth: z
          .number()
          .int()
          .min(MIN_REVIEW_DEPTH)
          .max(MAX_REVIEW_DEPTH)
          .optional()
          .describe(`Search depth per position (default ${DEFAULT_REVIEW_DEPTH}, max ${MAX_REVIEW_DEPTH}); reached only if max_seconds allows.`),
        max_seconds: z
          .number()
          .int()
          .min(MIN_REVIEW_SECONDS)
          .max(MAX_REVIEW_SECONDS)
          .optional()
          .describe(`Time limit for the whole review (default ${DEFAULT_REVIEW_SECONDS}). Many clients give up after 60 seconds.`),
      },
      outputSchema: {
        players: z.object({ white: z.string().nullable(), black: z.string().nullable() }),
        result: z.enum(['1-0', '0-1', '1/2-1/2', '*']),
        ending,
        opening: z
          .object({ eco: z.string(), name: z.string(), pgn: z.string(), guide_url: z.string().optional() })
          .nullable(),
        white: sideSummary,
        black: sideSummary,
        key_moments: z
          .array(
            z.object({
              move: z.string().describe('"12. Nf3" or "12... Nc6".'),
              ply: z.number().int().describe('Half-move number, from 1.'),
              side,
              quality: z.enum(['best', 'good', 'inaccuracy', 'mistake', 'blunder']),
              win_chance_lost: z.number().describe("Percentage points of the player's winning chances."),
              evaluation_before: evaluationSchema,
              evaluation_after: evaluationSchema,
              best_move: z.object({ uci: z.string(), san: z.string() }),
              best_line: z.string().describe('What the engine would have played, numbered SAN.'),
              fen: z.string().describe('The position before the move.'),
            })
          )
          .describe('In game order.'),
        biggest_mistake: z.string().nullable().describe('The key moment that cost the most.'),
        evaluations: z.array(z.string()).describe("After each half-move, from White's point of view."),
        lowest_depth: z.number().int(),
        seconds: z.number(),
        engine: z.string(),
        notes: z.array(z.string()),
      },
      annotations: READ_ONLY,
    },
    async ({ pgn, fen, player, max_key_moments, depth, max_seconds }, extra) => {
      const game = parseGame(pgn, fen)
      if (!game.ok) return fail(game.code, game.message)
      const progressToken = extra._meta?.progressToken
      try {
        const review = await reviewGame(game, {
          player,
          maxKeyMoments: max_key_moments,
          depth,
          maxSeconds: max_seconds,
          signal: extra.signal,
          onProgress: (progress, total) => {
            if (progressToken === undefined) return
            // A client that stopped listening must not end the review.
            void extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total } }).catch(() => undefined)
          },
        })
        return ok(formatReview(review), review)
      } catch (err) {
        return fail('engine_error', `The review failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  )
}
