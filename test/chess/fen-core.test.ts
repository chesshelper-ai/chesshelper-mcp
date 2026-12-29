import { describe, expect, it } from "vitest"
import {
  MAX_FULLMOVE_NUMBER,
  MAX_HALFMOVE_CLOCK,
  normalizeEnPassant,
  normalizeFen,
  validateFEN,
} from '../../src/chess/fen-core.js'

// Every expectation here was checked against the official Stockfish 19 binary
// (stockfish-linux-x86-64-universal, tag sf_19): `position fen <fen>` then `d`.
// "exits" = it printed `info string CRITICAL ERROR: ... Reason: <reason>` and
// quit; otherwise the expected en-passant field is the one in its `Fen:` line.

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"

describe("halfmove clock and fullmove number ranges (Stockfish 19 exits above them)", () => {
  it.each([
    ["0", true],
    ["99", true],
    ["32767", true],
    ["32768", false], // Rule50 counter out of range
    ["2147483648", false],
    ["99999999999", false],
  ])("halfmove %s -> valid %s", (halfmove, valid) => {
    const result = validateFEN(`${START} w KQkq - ${halfmove} 1`)
    expect(result.valid).toBe(valid)
    if (!valid) expect(result.code).toBe("halfmove_range")
  })

  it.each([
    ["1", true],
    ["100000", true],
    ["100001", false], // Game ply out of range
    ["2147483648", false],
  ])("fullmove %s -> valid %s", (fullmove, valid) => {
    const result = validateFEN(`${START} w KQkq - 0 ${fullmove}`)
    expect(result.valid).toBe(valid)
    if (!valid) expect(result.code).toBe("fullmove_range")
  })

  it("exports the limits Stockfish 19 uses", () => {
    expect(MAX_HALFMOVE_CLOCK).toBe(32767)
    expect(MAX_FULLMOVE_NUMBER).toBe(100000)
  })
})

describe("promoted pieces (Stockfish 19: 'Too many pieces for WHITE/BLACK')", () => {
  it.each([
    // a third knight / second queen needs a missing pawn
    ["rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPP1/RNBQKBNR w - - 0 1"],
    ["rnbqkbnr/pppppppp/8/8/8/2Q5/PPPPPPP1/RNBQKBNR w - - 0 1"],
    ["rnbqkbnr/ppppppp1/2q5/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1"],
    // no pawns: up to 8 promoted pieces
    ["4k3/8/8/8/8/8/Q7/QQQQKQQQ b - - 0 1"], // 8 queens: 7 promoted
    ["4k3/8/8/8/8/8/NNNNNNNN/NN1K4 b - - 0 1"], // 10 knights: 8 promoted
  ])("accepts %s", (fen) => {
    expect(validateFEN(fen)).toEqual({ valid: true })
  })

  it.each([
    ["4k3/8/8/8/8/8/NNNNNNNN/NNNK4 b - - 0 1"], // 11 knights: 9 promoted
    ["4k3/8/8/8/8/P7/NNNNNNNN/NN1K4 b - - 0 1"], // 10 knights (8 promoted) but only 7 pawns missing
    ["4k3/8/8/8/8/8/NNNNNNN1/NNNKNNN1 b - - 0 1"],
  ])("rejects %s with too_many_majors", (fen) => {
    expect(validateFEN(fen)).toMatchObject({ valid: false, code: "too_many_majors" })
  })

  it("keeps too_many_pieces for more than 8 pawns or 16 pieces", () => {
    expect(validateFEN("4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1")).toMatchObject({ code: "too_many_pieces" })
    // 33 pieces: Stockfish 19 says "More than 32 pieces on the board"
    expect(validateFEN("rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPPP/RNBQKBNR w - - 0 1")).toMatchObject({
      code: "too_many_pieces",
    })
  })
})

describe("normalizeEnPassant (Stockfish 19 ignores unusable squares)", () => {
  it.each([
    // a pawn can take: kept
    ["3k4/8/8/4pP2/8/3K4/8/8 w - e6 0 20", "e6"],
    ["8/1k6/8/8/3Pp3/8/8/5K2 b - d3 0 20", "d3"],
    ["7k/8/8/3PpP2/8/3K4/8/8 w - e6 0 20", "e6"],
    ["k7/8/8/8/2pPp3/8/5K2/8 b - d3 0 20", "d3"],
    // the white bishop on f2 pins nothing
    ["3k4/8/8/8/3Pp3/8/5B2/5K2 b - d3 0 20", "d3"],
    // no enemy pawn in front of the square
    ["8/1k6/8/3P4/8/8/8/5K2 w - e6 0 20", "-"],
    ["8/8/6k1/8/2p5/8/8/7K b - d3 0 20", "-"],
    // no pawn of ours beside it
    ["8/k7/8/4p3/8/3K4/8/8 w - e6 0 20", "-"],
    ["5k2/8/8/8/3P4/8/8/6K1 b - d3 0 20", "-"],
    // the square or the one behind it is occupied
    ["8/1k6/4n3/4pP2/8/6K1/8/8 w - e6 0 20", "-"],
    ["8/4n1k1/8/3Pp3/8/K7/8/8 w - e6 0 20", "-"],
    // taking would expose our king along the rank (both pawns leave it)
    ["8/6k1/8/K3pP1r/8/8/8/8 w - e6 0 20", "-"],
    ["8/8/8/8/R2Pp2k/8/8/5K2 b - d3 0 20", "-"],
    ["2k5/8/8/K2Pp2q/8/8/8/8 w - e6 0 20", "-"],
    // the capturing pawn is pinned on a diagonal
    ["k7/4b3/8/4pP2/8/8/8/K7 w - e6 0 20", "-"],
    // our king is in check from a knight, which the capture does not stop
    ["8/1k6/8/3Pp3/8/8/4n3/2K5 w - e6 0 20", "-"],
    ["3k4/5N2/8/8/2pP4/8/8/7K b - d3 0 20", "-"],
  ])("%s -> %s", (fen, ep) => {
    expect(validateFEN(fen).valid).toBe(true)
    expect(normalizeEnPassant(fen).split(" ")[3]).toBe(ep)
  })

  it("clears the square many FEN writers set after 1.e4", () => {
    expect(normalizeEnPassant("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1")).toBe(
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    )
  })

  it("leaves FENs without an en-passant square alone", () => {
    expect(normalizeEnPassant(`${START} w KQkq - 0 1`)).toBe(`${START} w KQkq - 0 1`)
  })
})

describe("normalizeFen", () => {
  it("joins the fields with single spaces, so no newline reaches the engine", () => {
    const fen = "4k3/8/8/8/8/8/8/4K3\nw  -\t- 0\r\n1"
    expect(validateFEN(fen).valid).toBe(true)
    expect(normalizeFen(fen)).toBe("4k3/8/8/8/8/8/8/4K3 w - - 0 1")
  })

  it("normalizes castling and en passant together", () => {
    // no rook on h1, and no black pawn can take on e3
    expect(normalizeFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQK3 b KQkq e3 0 1")).toBe(
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQK3 b Qkq - 0 1"
    )
  })
})
