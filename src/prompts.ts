/** Ready-made prompts that clients show as commands. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { FAIR_PLAY } from './tools/shared.js'

const ask = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] })

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'review_my_game',
    {
      title: 'Review my game',
      description: `Find the turning points of a finished game and what to learn from them. ${FAIR_PLAY}`,
      argsSchema: {
        pgn: z.string().describe('The game as PGN, or just its moves.'),
        player: z.string().optional().describe('The side you played: white or black.'),
      },
    },
    ({ pgn, player }) =>
      ask(
        `Review this finished chess game${player?.trim() ? `. I played ${player.trim()}` : ''}.\n\n` +
          'Use review_game to find the moves that cost the most. For the two or three most important ones, tell me in ' +
          'plain words what the move allowed, what was better and why, and show the position with draw_board. Check any ' +
          'other line you mention with analyze_position instead of guessing. End with one or two things to practise.\n\n' +
          pgn
      )
  )

  server.registerPrompt(
    'explain_position',
    {
      title: 'Explain a position',
      description: `Who stands better, why, and what both sides want to do. ${FAIR_PLAY}`,
      argsSchema: { fen: z.string().describe('The position in FEN.') },
    },
    ({ fen }) =>
      ask(
        'Explain this chess position to me.\n\n' +
          'Use analyze_position with the top three lines, and draw_board to show it with the best move as an arrow. Then ' +
          'tell me who stands better and why, what each side wants to do, and what separates the best move from the ' +
          `other two.\n\nFEN: ${fen}`
      )
  )

  server.registerPrompt(
    'learn_opening',
    {
      title: 'Learn an opening',
      description: 'The main moves, ideas and usual mistakes of an opening.',
      argsSchema: {
        opening: z.string().describe('A name like "Caro-Kann Defense", or the first moves like "1. e4 c6".'),
        side: z.string().optional().describe('The side you want to play: white or black.'),
      },
    },
    ({ opening, side }) =>
      ask(
        `Teach me this chess opening: ${opening}${side?.trim() ? `. I want to play it as ${side.trim()}` : ''}.\n\n` +
          'Check its name and moves with lookup_opening. Show the main position with play_moves and draw_board, explain the ' +
          'plans of both sides, and give two or three replies I should expect. Check every line you recommend with ' +
          'analyze_position. If lookup_opening returns a guide link, include it.'
      )
  )
}
