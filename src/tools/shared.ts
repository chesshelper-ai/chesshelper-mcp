/** What the tool definitions have in common. */
import { z } from 'zod'

export const FAIR_PLAY =
  'For analysis and study: using engine help in games against other people breaks Chess.com and Lichess rules.'

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

export const fenInput = z
  .string()
  .max(200)
  .describe(
    'Position in FEN, e.g. "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1". ' +
      'The halfmove and fullmove counters may be left out.'
  )

export const side = z.enum(['white', 'black'])

export const evaluationSchema = z.object({
  cp: z.number().int().optional().describe("Centipawns from White's point of view; positive favors White."),
  mate: z
    .number()
    .int()
    .optional()
    .describe('Moves to mate: positive = White mates, negative = Black mates, 0 = already checkmate.'),
  text: z.string().describe('"+0.31", "-1.20", "#3" (White mates in 3), "#-2" (Black mates in 2).'),
  white_win_chance: z.number().describe("White's winning chances in percent (Lichess formula)."),
})

export type ToolResult = {
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export function ok(text: string, structured: object): ToolResult {
  return { content: [{ type: 'text', text }], structuredContent: structured as Record<string, unknown> }
}

export function fail(code: string, message: string): ToolResult {
  return { content: [{ type: 'text', text: `Error [${code}]: ${message}` }], isError: true }
}
