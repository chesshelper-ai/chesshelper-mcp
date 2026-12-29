import { describe, expect, it } from 'vitest'
import { arrowGeometry, assembleSvgDocument, placementToPieces } from '../src/board/svg.js'
import { DEFAULT_CONFIG, type Arrow } from '../src/board/types.js'

const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'

function render(opts: { orientation?: 'white' | 'black'; arrows?: Arrow[]; size?: number; coordinates?: boolean } = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    size: opts.size ?? 400,
    orientation: opts.orientation ?? 'white',
    showCoordinates: opts.coordinates ?? true,
  }
  return assembleSvgDocument(placementToPieces(START_PLACEMENT), opts.arrows ?? [], config, 'test')
}

describe('draw_board rendering', () => {
  it('places the 32 starting pieces', () => {
    const pieces = placementToPieces(START_PLACEMENT)
    expect(pieces).toHaveLength(32)
    expect(pieces[0]).toEqual({ piece: 'r', file: 0, rank: 0 })
    expect(pieces.at(-1)).toEqual({ piece: 'R', file: 7, rank: 7 })
  })

  it('produces a well-formed SVG document', () => {
    const svg = render()
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"')).toBe(true)
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true)
    // Outer svg + one nested svg per piece, each closed.
    expect(svg.match(/<svg\b/g)).toHaveLength(33)
    expect(svg.match(/<\/svg>/g)).toHaveLength(33)
    expect(svg.match(/<rect\b/g)).toHaveLength(64)
    expect(svg.match(/<text\b/g)).toHaveLength(16)
    expect(svg).not.toMatch(/NaN|undefined/)
  })

  it('flips the board for Black', () => {
    const white = render()
    const black = render({ orientation: 'black' })
    // The white rook on a1 is bottom-left for White and top-right for Black (50px squares).
    expect(white).toContain('<svg x="2" y="352" width="46" height="46" viewBox="0 0 45 45">')
    expect(black).toContain('<svg x="352" y="2" width="46" height="46" viewBox="0 0 45 45">')
    expect(black).toMatch(/>h<\/text>[\s\S]*>a<\/text>/)
  })

  it('draws arrows over the pieces and tints only the first arrow\'s squares', () => {
    const svg = render({
      arrows: [
        { from: 'e2', to: 'e4', color: 'cyan', highlight: true },
        { from: 'g8', to: 'f6', color: 'amber', highlight: false },
      ],
    })
    expect(svg.match(/<polygon\b/g)).toHaveLength(4)
    expect(svg.match(/<rect\b/g)).toHaveLength(66)
    expect(svg).toContain('0, 220, 255')
    expect(svg).toContain('255, 190, 20')
    // Arrow layers come after the last piece.
    expect(svg.lastIndexOf('<polygon')).toBeGreaterThan(svg.lastIndexOf('viewBox="0 0 45 45"'))
  })

  it('scales the arrowhead with the board', () => {
    const small = arrowGeometry(4, 6, 4, 4, 25, 'white')
    const large = arrowGeometry(4, 6, 4, 4, 100, 'white')
    const headLength = (g: typeof small) => Math.abs(g.head[0][1] - g.line.y2)
    expect(headLength(large) / headLength(small)).toBeCloseTo(4)
  })

  it('omits coordinates on request', () => {
    expect(render({ coordinates: false })).not.toContain('<text')
  })
})
