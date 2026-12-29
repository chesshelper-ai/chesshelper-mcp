/**
 * Pure SVG chess board rendering: squares, coordinates, Cburnett pieces and
 * move arrows. Ported from chesshelper.ai's board image renderer, with arrow
 * sizes scaled to the board so small diagrams stay readable.
 */
import { PIECE_SVG } from './pieces-data.js'
import type { Arrow, BoardConfig, PieceChar, PlacedPiece } from './types.js'

/** Arrow colours (RGB triplets): cyan for the main move, amber for others. */
const PALETTES = {
  cyan: { base: '0, 200, 255', bright: '0, 220, 255' },
  amber: { base: '255, 170, 0', bright: '255, 190, 20' },
} as const

type Palette = (typeof PALETTES)[keyof typeof PALETTES]

/** Stroke widths and dash pattern of the arrow, in board pixels at size 800. */
const ARROW_STYLE = {
  glowWidth: 16,
  lineWidth: 8,
  dash: [8, 16],
} as const

const VALID_PIECES = new Set('KQRBNPkqrbnp'.split(''))

/** Rounds to 2 decimals so the SVG stays compact. */
const n = (x: number) => Math.round(x * 100) / 100

/**
 * Convert algebraic square notation (e.g., "e4") to file/rank indices.
 * rank 0 = rank 8 (top of board), rank 7 = rank 1 (bottom).
 */
export function squareToIndices(square: string): { file: number; rank: number } {
  if (!/^[a-h][1-8]$/.test(square)) {
    throw new Error(`Invalid square: "${square}"`)
  }
  return { file: square.charCodeAt(0) - 'a'.charCodeAt(0), rank: 8 - Number(square[1]) }
}

/** Parses the piece placement field ("rnbqkbnr/pppppppp/8/...") into pieces. */
export function placementToPieces(placement: string): PlacedPiece[] {
  const pieces: PlacedPiece[] = []
  placement.split('/').forEach((row, rankIdx) => {
    let fileIdx = 0
    for (const char of row) {
      if (VALID_PIECES.has(char)) {
        pieces.push({ piece: char as PieceChar, file: fileIdx, rank: rankIdx })
        fileIdx++
      } else {
        fileIdx += parseInt(char, 10)
      }
    }
  })
  return pieces
}

function display(file: number, rank: number, config: BoardConfig): { file: number; rank: number } {
  return config.orientation === 'white' ? { file, rank } : { file: 7 - file, rank: 7 - rank }
}

/** Generate SVG for the chess board squares. */
export function generateBoardSquares(config: BoardConfig): string {
  const squareSize = config.size / 8
  const parts: string[] = []

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const isLight = (rank + file) % 2 === 0
      const color = isLight ? config.lightSquare : config.darkSquare
      parts.push(
        `<rect x="${n(file * squareSize)}" y="${n(rank * squareSize)}" ` +
          `width="${n(squareSize)}" height="${n(squareSize)}" fill="${color}"/>`
      )
    }
  }

  return parts.join('\n')
}

/** Generate SVG for board coordinate labels (files along the bottom, ranks along the left). */
export function generateCoordinates(config: BoardConfig): string {
  if (!config.showCoordinates) return ''

  const squareSize = config.size / 8
  const fontSize = squareSize * config.coordinateFontScale
  const padding = fontSize * 0.35
  const parts: string[] = []

  const files = config.orientation === 'white'
    ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']

  for (let i = 0; i < 8; i++) {
    const x = i * squareSize + squareSize - padding
    const y = 7 * squareSize + squareSize - padding
    // Bottom row squares: rank index 7, alternating from (7+0)%2
    const isLight = (7 + i) % 2 === 0
    const color = isLight ? config.darkSquare : config.lightSquare

    parts.push(
      `<text x="${n(x)}" y="${n(y)}" ` +
        `font-family="${config.coordinateFont}" font-size="${n(fontSize)}" ` +
        `font-weight="bold" fill="${color}" text-anchor="end">${files[i]}</text>`
    )
  }

  const ranks = config.orientation === 'white'
    ? ['8', '7', '6', '5', '4', '3', '2', '1']
    : ['1', '2', '3', '4', '5', '6', '7', '8']

  for (let i = 0; i < 8; i++) {
    const x = padding
    const y = i * squareSize + padding + fontSize
    // Left column squares: file index 0, alternating from (i+0)%2
    const isLight = i % 2 === 0
    const color = isLight ? config.darkSquare : config.lightSquare

    parts.push(
      `<text x="${n(x)}" y="${n(y)}" ` +
        `font-family="${config.coordinateFont}" font-size="${n(fontSize)}" ` +
        `font-weight="bold" fill="${color}">${ranks[i]}</text>`
    )
  }

  return parts.join('\n')
}

/** Generate SVG fragment for all pieces on the board. */
export function generatePiecesSvg(pieces: PlacedPiece[], config: BoardConfig): string {
  const squareSize = config.size / 8
  const pieceSize = squareSize * 0.92
  const pieceOffset = (squareSize - pieceSize) / 2

  return pieces
    .map(({ piece, file, rank }) => {
      const d = display(file, rank, config)
      const x = d.file * squareSize + pieceOffset
      const y = d.rank * squareSize + pieceOffset
      return (
        `<svg x="${n(x)}" y="${n(y)}" width="${n(pieceSize)}" height="${n(pieceSize)}" viewBox="0 0 45 45">` +
        PIECE_SVG[piece] +
        `</svg>`
      )
    })
    .join('\n')
}

export interface ArrowGeometry {
  /** The shaft, from just off the origin square's centre to the arrowhead base. */
  line: { x1: number; y1: number; x2: number; y2: number }
  /** Arrowhead polygon: tip, base left, indented base centre, base right. */
  head: Array<[number, number]>
}

/** Arrow geometry between two squares given as file/rank indices (rank 0 = rank 8). */
export function arrowGeometry(
  fromFile: number, fromRank: number,
  toFile: number, toRank: number,
  squareSize: number, orientation: 'white' | 'black'
): ArrowGeometry {
  const flip = orientation === 'black'
  const fromCx = (flip ? 7 - fromFile : fromFile) * squareSize + squareSize / 2
  const fromCy = (flip ? 7 - fromRank : fromRank) * squareSize + squareSize / 2
  const toCx = (flip ? 7 - toFile : toFile) * squareSize + squareSize / 2
  const toCy = (flip ? 7 - toRank : toRank) * squareSize + squareSize / 2

  const dx = toCx - fromCx
  const dy = toCy - fromCy
  const distance = Math.sqrt(dx * dx + dy * dy)
  const ux = dx / distance
  const uy = dy / distance

  // Perpendicular unit vector
  const px = -uy
  const py = ux

  // The original sizes were tuned for an 800px board (100px squares).
  const scale = squareSize / 100
  const startOffset = squareSize * 0.3
  const arrowheadLength = 18 * scale
  const arrowheadWidth = 12 * scale
  const endOffset = squareSize * 0.2

  const x1 = fromCx + ux * startOffset
  const y1 = fromCy + uy * startOffset
  const tipX = toCx - ux * endOffset
  const tipY = toCy - uy * endOffset
  const x2 = tipX - ux * arrowheadLength
  const y2 = tipY - uy * arrowheadLength

  return {
    line: { x1, y1, x2, y2 },
    head: [
      [tipX, tipY],
      [tipX - ux * arrowheadLength + px * arrowheadWidth, tipY - uy * arrowheadLength + py * arrowheadWidth],
      // Indented base point for a sleek arrowhead shape
      [tipX - ux * (arrowheadLength * 0.6), tipY - uy * (arrowheadLength * 0.6)],
      [tipX - ux * arrowheadLength - px * arrowheadWidth, tipY - uy * arrowheadLength - py * arrowheadWidth],
    ],
  }
}

function squareHighlight(square: string, fill: string, pal: Palette, config: BoardConfig): string {
  const squareSize = config.size / 8
  const { file, rank } = squareToIndices(square)
  const d = display(file, rank, config)
  return (
    `<rect x="${n(d.file * squareSize)}" y="${n(d.rank * squareSize)}" ` +
    `width="${n(squareSize)}" height="${n(squareSize)}" fill="${fill}" ` +
    `stroke="rgba(${pal.bright}, 0.6)" stroke-width="${n(2 * (squareSize / 100))}" rx="${n(3 * (squareSize / 100))}"/>`
  )
}

/** Source and destination square tints (render under pieces). */
function generateArrowHighlights(arrow: Arrow, config: BoardConfig): string {
  const pal = PALETTES[arrow.color]
  return [
    squareHighlight(arrow.from, `rgba(${pal.base}, 0.3)`, pal, config),
    squareHighlight(arrow.to, `rgba(${pal.bright}, 0.45)`, pal, config),
  ].join('\n')
}

/**
 * Arrow line + arrowhead as inline SVG elements (render over pieces). Uses a
 * polygon arrowhead instead of SVG markers, which some renderers ignore.
 */
function generateArrowElements(arrow: Arrow, config: BoardConfig): string {
  const squareSize = config.size / 8
  const pal = PALETTES[arrow.color]
  const from = squareToIndices(arrow.from)
  const to = squareToIndices(arrow.to)
  const { line, head } = arrowGeometry(from.file, from.rank, to.file, to.rank, squareSize, config.orientation)
  const { x1, y1, x2, y2 } = line
  const points = head.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')
  const scale = squareSize / 100
  const ends = `x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"`

  return [
    // Glow: wider, semi-transparent line behind the main line
    `<line ${ends} stroke="rgba(${pal.base}, 0.25)" stroke-width="${n(ARROW_STYLE.glowWidth * scale)}" stroke-linecap="round"/>`,
    // Main dashed line
    `<line ${ends} stroke="rgba(255, 255, 255, 0.9)" stroke-width="${n(ARROW_STYLE.lineWidth * scale)}" ` +
      `stroke-linecap="round" stroke-dasharray="${ARROW_STYLE.dash.map((d) => n(d * scale)).join(',')}"/>`,
    // Arrowhead glow, then the arrowhead
    `<polygon points="${points}" fill="rgba(${pal.base}, 0.3)"/>`,
    `<polygon points="${points}" fill="rgba(${pal.bright}, 0.95)"/>`,
  ].join('\n')
}

/**
 * Assemble the complete SVG document.
 *
 * Layer order: squares, coordinates, arrow square tints (under pieces),
 * pieces, arrows (over pieces).
 */
export function assembleSvgDocument(
  pieces: PlacedPiece[],
  arrows: Arrow[],
  config: BoardConfig,
  label: string
): string {
  const layers: string[] = [generateBoardSquares(config), generateCoordinates(config)]
  for (const arrow of arrows) {
    if (arrow.highlight) layers.push(generateArrowHighlights(arrow, config))
  }
  layers.push(generatePiecesSvg(pieces, config))
  for (const arrow of arrows) layers.push(generateArrowElements(arrow, config))

  const escaped = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${config.size}" height="${config.size}" ` +
      `viewBox="0 0 ${config.size} ${config.size}" role="img" aria-label="${escaped}">`,
    layers.filter(Boolean).join('\n'),
    `</svg>`,
  ].join('\n')
}
