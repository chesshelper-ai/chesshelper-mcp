/**
 * FEN (Forsyth-Edwards Notation) Validation Utility
 *
 * Pure, dependency-free and the same code that validates positions for the
 * chesshelper.ai API and its in-browser tools.
 *
 * FEN strings represent chess positions with 6 space-separated fields:
 * 1. Piece placement (8 ranks separated by '/')
 * 2. Active color ('w' or 'b')
 * 3. Castling availability ('K', 'Q', 'k', 'q' combinations or '-')
 * 4. En passant target square (e.g., 'e3' or '-')
 * 5. Halfmove clock (moves since last pawn move or capture)
 * 6. Fullmove number (starts at 1, incremented after Black's move)
 */

/**
 * Valid piece characters in FEN notation
 */
const VALID_PIECES = ['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p']

/**
 * Valid file characters (columns a-h)
 */
const VALID_FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

/**
 * Stable reason for a rejected FEN. Callers map it to their own text (the
 * tools' UI, analytics); the `error` message is for logs and the API only.
 *
 * The position checks follow Stockfish 19's `Position::set` (src/position.cpp
 * at tag sf_19), which prints `info string CRITICAL ERROR` and exits on each of
 * them. Where Stockfish 19 quietly ignores a field instead (an en-passant square
 * no pawn can use, impossible castling rights), `normalizeFen` clears it rather
 * than rejecting the FEN.
 */
export type FenErrorCode =
  | 'fen_fields'
  | 'fen_placement'
  | 'fen_active_color'
  | 'fen_castling'
  | 'fen_en_passant'
  | 'fen_halfmove'
  | 'fen_fullmove'
  | 'king_count'
  | 'pawn_back_rank'
  | 'too_many_pieces'
  | 'too_many_majors'
  | 'halfmove_range'
  | 'fullmove_range'
  | 'idle_king_in_check'

/** Stockfish 19 exits on a halfmove clock above this ("Rule50 counter out of range"). */
export const MAX_HALFMOVE_CLOCK = 32767
/** Stockfish 19 exits on a fullmove number above this ("Game ply out of range"). */
export const MAX_FULLMOVE_NUMBER = 100000

export type FenValidation = { valid: boolean; error?: string; code?: FenErrorCode }

/**
 * Validates a single rank (row) of the piece placement field
 * @param rank - A single rank string from the FEN
 * @returns true if valid, false otherwise
 */
function validateRank(rank: string): boolean {
  let squareCount = 0

  for (const char of rank) {
    if (VALID_PIECES.includes(char)) {
      // Piece occupies one square
      squareCount += 1
    } else if (char >= '1' && char <= '8') {
      // Number represents empty squares
      squareCount += parseInt(char, 10)
    } else {
      // Invalid character
      return false
    }
  }

  // Each rank must have exactly 8 squares
  return squareCount === 8
}

/**
 * Validates the piece placement field (first field of FEN)
 * @param placement - The piece placement string
 * @returns true if valid, false otherwise
 */
function validatePiecePlacement(placement: string): boolean {
  const ranks = placement.split('/')

  // Must have exactly 8 ranks
  if (ranks.length !== 8) {
    return false
  }

  // Each rank must be valid
  return ranks.every(validateRank)
}

/**
 * Validates the active color field
 * @param color - The active color string
 * @returns true if valid ('w' or 'b'), false otherwise
 */
function validateActiveColor(color: string): boolean {
  return color === 'w' || color === 'b'
}

/**
 * Validates the castling availability field
 * @param castling - The castling availability string
 * @returns true if valid, false otherwise
 */
function validateCastling(castling: string): boolean {
  if (castling === '-') {
    return true
  }

  // Check for valid characters and no duplicates
  const validChars = ['K', 'Q', 'k', 'q']
  const seen = new Set<string>()

  for (const char of castling) {
    if (!validChars.includes(char)) {
      return false
    }
    if (seen.has(char)) {
      return false // Duplicate castling right
    }
    seen.add(char)
  }

  // Must be in correct order: K before Q, k before q, uppercase before lowercase
  const order = 'KQkq'
  let lastIndex = -1
  for (const char of castling) {
    const index = order.indexOf(char)
    if (index <= lastIndex) {
      return false
    }
    lastIndex = index
  }

  return castling.length > 0 && castling.length <= 4
}

/**
 * Validates the en passant target square field
 * @param enPassant - The en passant target square string
 * @param activeColor - The active color ('w' or 'b')
 * @returns true if valid, false otherwise
 */
function validateEnPassant(enPassant: string, activeColor: string): boolean {
  if (enPassant === '-') {
    return true
  }

  // Must be exactly 2 characters
  if (enPassant.length !== 2) {
    return false
  }

  const file = enPassant[0]
  const rank = enPassant[1]

  // File must be a-h
  if (!VALID_FILES.includes(file)) {
    return false
  }

  // Rank must be 3 (if white to move) or 6 (if black to move)
  if (activeColor === 'w') {
    return rank === '6' // White captures en passant on rank 6
  } else {
    return rank === '3' // Black captures en passant on rank 3
  }
}

/**
 * Validates the halfmove clock field
 * @param halfmove - The halfmove clock string
 * @returns true if valid non-negative integer, false otherwise
 */
function validateHalfmoveClock(halfmove: string): boolean {
  const num = parseInt(halfmove, 10)
  return !isNaN(num) && num >= 0 && halfmove === num.toString()
}

/**
 * Validates the fullmove number field
 * @param fullmove - The fullmove number string
 * @returns true if valid positive integer, false otherwise
 */
function validateFullmoveNumber(fullmove: string): boolean {
  const num = parseInt(fullmove, 10)
  return !isNaN(num) && num >= 1 && fullmove === num.toString()
}

type Squares = Map<string, string> // key "rankIdx,fileIdx" where (0,0) = a1

function parsePlacement(placement: string): Squares {
  const squares: Squares = new Map()
  const rows = placement.split('/') // rows[0] is rank 8
  rows.forEach((row, i) => {
    const rankIdx = 7 - i
    let fileIdx = 0
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        fileIdx += parseInt(ch, 10)
      } else {
        squares.set(`${rankIdx},${fileIdx}`, ch)
        fileIdx++
      }
    }
  })
  return squares
}

const KNIGHT_OFFSETS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]
const KING_OFFSETS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const ORTHOGONALS = [[1, 0], [-1, 0], [0, 1], [0, -1]]

function isSquareAttacked(squares: Squares, rankIdx: number, fileIdx: number, byWhite: boolean): boolean {
  const at = (r: number, f: number) => squares.get(`${r},${f}`)

  // A white pawn attacks the rank above it, so an attacking white pawn sits one rank below.
  const pawn = byWhite ? 'P' : 'p'
  const pawnRank = byWhite ? rankIdx - 1 : rankIdx + 1
  if (at(pawnRank, fileIdx - 1) === pawn || at(pawnRank, fileIdx + 1) === pawn) return true

  const knight = byWhite ? 'N' : 'n'
  if (KNIGHT_OFFSETS.some(([dr, df]) => at(rankIdx + dr, fileIdx + df) === knight)) return true

  const king = byWhite ? 'K' : 'k'
  if (KING_OFFSETS.some(([dr, df]) => at(rankIdx + dr, fileIdx + df) === king)) return true

  const sliders: Array<[number[][], string[]]> = [
    [DIAGONALS, byWhite ? ['B', 'Q'] : ['b', 'q']],
    [ORTHOGONALS, byWhite ? ['R', 'Q'] : ['r', 'q']],
  ]
  for (const [dirs, pieces] of sliders) {
    for (const [dr, df] of dirs) {
      let r = rankIdx + dr
      let f = fileIdx + df
      while (r >= 0 && r < 8 && f >= 0 && f < 8) {
        const p = at(r, f)
        if (p) {
          if (pieces.includes(p)) return true
          break
        }
        r += dr
        f += df
      }
    }
  }
  return false
}

/** Pieces beyond the starting set (2 N, 2 B, 2 R, 1 Q) can only come from promoted pawns. */
function promotedPieceCount(pieces: string[]): number {
  const count = (p: string) => pieces.filter((x) => x.toUpperCase() === p).length
  return (
    Math.max(count('N') - 2, 0) + Math.max(count('B') - 2, 0) +
    Math.max(count('R') - 2, 0) + Math.max(count('Q') - 1, 0)
  )
}

/**
 * Checks that a structurally valid FEN describes a position a chess engine can
 * search. Each check matches a condition on which Stockfish 19 prints
 * `CRITICAL ERROR` and exits (older versions segfaulted on the first and last).
 * Board readers produce kingless boards and idle kings in check when they read
 * a board mid-update.
 * @param fen - A FEN that already passed the structural checks
 * @returns Object with valid boolean and optional error message
 */
export function validatePositionLegality(fen: string): FenValidation {
  const [placement, activeColor, , , halfmove, fullmove] = fen.trim().split(/\s+/)
  const squares = parsePlacement(placement)
  const pieces = Array.from(squares.values())

  const whiteKings = pieces.filter((p) => p === 'K').length
  const blackKings = pieces.filter((p) => p === 'k').length
  if (whiteKings !== 1 || blackKings !== 1) {
    return { valid: false, error: 'Illegal position: each side must have exactly one king', code: 'king_count' }
  }

  for (const [key, p] of Array.from(squares)) {
    const rankIdx = Number(key.split(',')[0])
    if ((p === 'P' || p === 'p') && (rankIdx === 0 || rankIdx === 7)) {
      return { valid: false, error: 'Illegal position: pawn on the back rank', code: 'pawn_back_rank' }
    }
  }

  const white = pieces.filter((p) => p === p.toUpperCase())
  const black = pieces.filter((p) => p !== p.toUpperCase())
  if (
    white.length > 16 || black.length > 16 ||
    white.filter((p) => p === 'P').length > 8 || black.filter((p) => p === 'p').length > 8
  ) {
    return { valid: false, error: 'Illegal position: too many pieces', code: 'too_many_pieces' }
  }

  // Stockfish 19 "Too many pieces for WHITE/BLACK": more promoted pieces than
  // missing pawns. The code name says majors, but knights and bishops count too.
  for (const side of [white, black]) {
    const pawns = side.filter((p) => p.toUpperCase() === 'P').length
    if (promotedPieceCount(side) > 8 - pawns) {
      return {
        valid: false,
        error: 'Illegal position: more promoted pieces than missing pawns',
        code: 'too_many_majors',
      }
    }
  }

  // Stockfish 19 "Rule50 counter out of range" / "Game ply out of range". Missing
  // or non-numeric counters are validateFEN's business, so only check numbers.
  if (Number(halfmove) > MAX_HALFMOVE_CLOCK) {
    return {
      valid: false,
      error: `Unsupported position: halfmove clock above ${MAX_HALFMOVE_CLOCK}`,
      code: 'halfmove_range',
    }
  }
  if (Number(fullmove) > MAX_FULLMOVE_NUMBER) {
    return {
      valid: false,
      error: `Unsupported position: fullmove number above ${MAX_FULLMOVE_NUMBER}`,
      code: 'fullmove_range',
    }
  }

  // The side NOT to move must not be in check: the mover could capture the king.
  const idleKing = activeColor === 'w' ? 'k' : 'K'
  const attackerIsWhite = activeColor === 'w'
  for (const [key, p] of Array.from(squares)) {
    if (p === idleKing) {
      const [r, f] = key.split(',').map(Number)
      if (isSquareAttacked(squares, r, f, attackerIsWhite)) {
        return { valid: false, error: 'Illegal position: side not to move is in check', code: 'idle_king_in_check' }
      }
    }
  }

  return { valid: true }
}

/** Castling right -> the squares its king and rook must still stand on. */
const CASTLING_SQUARES: Record<string, { king: [string, string]; rook: [string, string] }> = {
  K: { king: ['0,4', 'K'], rook: ['0,7', 'R'] },
  Q: { king: ['0,4', 'K'], rook: ['0,0', 'R'] },
  k: { king: ['7,4', 'k'], rook: ['7,7', 'r'] },
  q: { king: ['7,4', 'k'], rook: ['7,0', 'r'] },
}

/**
 * Drops castling rights that the board makes impossible: the king or the rook
 * is no longer on its starting square. Stockfish trusts the castling field and
 * walks off the board looking for the missing rook (older builds crashed with
 * SIGSEGV). Expects a structurally valid FEN.
 */
export function normalizeCastling(fen: string): string {
  const fields = fen.trim().split(/\s+/)
  if (fields.length !== 6 || fields[2] === '-') return fen.trim()
  const squares = parsePlacement(fields[0])
  const kept = Array.from(fields[2])
    .filter((right) => {
      const need = CASTLING_SQUARES[right]
      return need && squares.get(need.king[0]) === need.king[1] && squares.get(need.rook[0]) === need.rook[1]
    })
    .join('')
  fields[2] = kept || '-'
  return fields.join(' ')
}

/**
 * Whether Stockfish 19 keeps this en-passant square (position.cpp, Position::set
 * step 4). It keeps it only if a pawn of the side to move attacks the square, an
 * enemy pawn stands in front of it, the square and the one behind it are empty,
 * and at least one capturing pawn can take without leaving its king in check.
 */
function enPassantIsUsable(squares: Squares, activeColor: string, enPassant: string): boolean {
  const white = activeColor === 'w'
  const epFile = enPassant.charCodeAt(0) - 'a'.charCodeAt(0)
  const epRank = Number(enPassant[1]) - 1
  const dir = white ? 1 : -1 // the side to move's pawn direction
  const ourPawn = white ? 'P' : 'p'
  const theirPawn = white ? 'p' : 'P'
  const at = (r: number, f: number) => squares.get(`${r},${f}`)

  // The enemy pawn that just moved two squares, and our pawns beside it.
  const pawnRank = epRank - dir
  if (at(pawnRank, epFile) !== theirPawn) return false
  if (at(epRank, epFile) || at(epRank + dir, epFile)) return false
  const capturers = [epFile - 1, epFile + 1].filter((f) => f >= 0 && f < 8 && at(pawnRank, f) === ourPawn)
  if (capturers.length === 0) return false

  const ourKing = white ? 'K' : 'k'
  const kingKey = Array.from(squares).find(([, p]) => p === ourKing)?.[0]
  if (!kingKey) return false
  const [kingRank, kingFile] = kingKey.split(',').map(Number)

  // Play the capture on a copy and ask whether the enemy then attacks our king.
  return capturers.some((f) => {
    const after: Squares = new Map(squares)
    after.delete(`${pawnRank},${f}`)
    after.delete(`${pawnRank},${epFile}`)
    after.set(`${epRank},${epFile}`, ourPawn)
    return !isSquareAttacked(after, kingRank, kingFile, !white)
  })
}

/**
 * Clears an en-passant square that Stockfish 19 would ignore, so every engine
 * and every lookup see the position Stockfish 19 searches. Many FEN writers set
 * one after every two-square pawn move, usually with no pawn able to capture.
 * Expects a FEN that passed validateFEN; anything else is returned unchanged
 * (trimmed).
 */
export function normalizeEnPassant(fen: string): string {
  const fields = fen.trim().split(/\s+/)
  if (fields.length !== 6 || fields[3] === '-') return fen.trim()
  const [placement, activeColor, , enPassant] = fields
  if (!/^[a-h][36]$/.test(enPassant) || enPassant[1] !== (activeColor === 'w' ? '6' : '3')) {
    return fen.trim()
  }
  if (!enPassantIsUsable(parsePlacement(placement), activeColor, enPassant)) fields[3] = '-'
  return fields.join(' ')
}

/**
 * Everything a FEN needs between validateFEN and an engine: single spaces
 * between fields (validateFEN accepts any whitespace, and a newline would end
 * the UCI `position` command early), no impossible castling rights (Stockfish
 * 15.1 segfaulted on them) and no unusable en-passant square (Stockfish 19
 * ignores it). Expects a FEN that passed validateFEN.
 */
export function normalizeFen(fen: string): string {
  return normalizeEnPassant(normalizeCastling(fen.trim().split(/\s+/).join(' ')))
}

/**
 * Validates a complete FEN string
 * @param fen - The FEN string to validate
 * @returns Object with success boolean and optional error message
 */
export function validateFEN(fen: string): FenValidation {
  // Trim whitespace
  const trimmedFen = fen.trim()

  // Split into fields
  const fields = trimmedFen.split(/\s+/)

  // Must have exactly 6 fields
  if (fields.length !== 6) {
    return {
      valid: false,
      error: `FEN must have 6 fields, got ${fields.length}`,
      code: 'fen_fields',
    }
  }

  const [placement, activeColor, castling, enPassant, halfmove, fullmove] = fields

  // Validate piece placement (field 1)
  if (!validatePiecePlacement(placement)) {
    return {
      valid: false,
      error: 'Invalid piece placement: must have 8 ranks with 8 squares each',
      code: 'fen_placement',
    }
  }

  // Validate active color (field 2)
  if (!validateActiveColor(activeColor)) {
    return {
      valid: false,
      error: 'Invalid active color: must be "w" or "b"',
      code: 'fen_active_color',
    }
  }

  // Validate castling availability (field 3)
  if (!validateCastling(castling)) {
    return {
      valid: false,
      error: 'Invalid castling availability: must be "-" or combination of "KQkq"',
      code: 'fen_castling',
    }
  }

  // Validate en passant target (field 4)
  if (!validateEnPassant(enPassant, activeColor)) {
    return {
      valid: false,
      error: 'Invalid en passant target: must be "-" or valid square (e.g., "e3" or "e6")',
      code: 'fen_en_passant',
    }
  }

  // Validate halfmove clock (field 5)
  if (!validateHalfmoveClock(halfmove)) {
    return {
      valid: false,
      error: 'Invalid halfmove clock: must be a non-negative integer',
      code: 'fen_halfmove',
    }
  }

  // Validate fullmove number (field 6)
  if (!validateFullmoveNumber(fullmove)) {
    return {
      valid: false,
      error: 'Invalid fullmove number: must be a positive integer',
      code: 'fen_fullmove',
    }
  }

  return validatePositionLegality(trimmedFen)
}

/**
 * Starting position FEN for reference
 */
export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/**
 * Checks if a FEN represents the starting position
 * @param fen - The FEN string to check
 * @returns true if it's the starting position
 */
export function isStartingPosition(fen: string): boolean {
  const trimmedFen = fen.trim()
  const fields = trimmedFen.split(/\s+/)
  const startingFields = STARTING_FEN.split(/\s+/)

  // Compare piece placement and active color (ignore move counters)
  return fields[0] === startingFields[0] && fields[1] === startingFields[1]
}

/**
 * Extracts the active color from a FEN string
 * @param fen - The FEN string
 * @returns 'w' for white, 'b' for black, or null if invalid
 */
export function getActiveColor(fen: string): 'w' | 'b' | null {
  const fields = fen.trim().split(/\s+/)
  if (fields.length >= 2) {
    const color = fields[1]
    if (color === 'w' || color === 'b') {
      return color
    }
  }
  return null
}

/**
 * Extracts the piece placement from a FEN string
 * @param fen - The FEN string
 * @returns The piece placement string or null if invalid
 */
export function getPiecePlacement(fen: string): string | null {
  const fields = fen.trim().split(/\s+/)
  if (fields.length >= 1 && validatePiecePlacement(fields[0])) {
    return fields[0]
  }
  return null
}
