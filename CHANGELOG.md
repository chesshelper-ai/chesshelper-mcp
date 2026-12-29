# Changelog

## 0.1.0 (2026-12-29)

First release.

- `analyze_position`: Stockfish 19 (bundled lite WebAssembly build, or a native binary via
  `STOCKFISH_PATH`) with depth, movetime and MultiPV limits; best move in UCI and SAN,
  White's-view evaluation, SAN lines.
- `validate_fen`: stable error codes matching Stockfish 19's position checks, normalized FEN.
- `legal_moves`: SAN and UCI move lists with check, mate, stalemate and draw flags.
- `opening_lookup`: ECO code and name from lichess-org/chess-openings by FEN or moves,
  with links to the chesshelper.ai opening guides.
- `board_svg`: SVG diagrams with orientation, size, coordinates and arrows.
