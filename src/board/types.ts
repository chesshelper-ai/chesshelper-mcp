/** A chess piece character from FEN: K Q R B N P k q r b n p */
export type PieceChar = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P' | 'k' | 'q' | 'r' | 'b' | 'n' | 'p'

/** A piece placed on the board */
export interface PlacedPiece {
  piece: PieceChar
  file: number // 0-7 (a-h)
  rank: number // 0-7 (rank 8 at top = 0, rank 1 at bottom = 7)
}

export type ArrowColor = 'cyan' | 'amber'

/** An arrow between two squares, e.g. { from: 'e2', to: 'e4' } */
export interface Arrow {
  from: string
  to: string
  color: ArrowColor
  /** Also tint the two squares (drawn under the pieces). */
  highlight: boolean
}

/** Board generation configuration */
export interface BoardConfig {
  size: number
  lightSquare: string
  darkSquare: string
  showCoordinates: boolean
  orientation: 'white' | 'black'
  coordinateFont: string
  coordinateFontScale: number
}

export const DEFAULT_CONFIG: BoardConfig = {
  size: 400,
  lightSquare: '#eeeed2',
  darkSquare: '#769656',
  showCoordinates: true,
  orientation: 'white',
  coordinateFont: 'Arial, Helvetica, sans-serif',
  coordinateFontScale: 0.22,
}
