# Changelog

## 0.2.0 (unreleased)

New:

- `review_game`: goes through a finished game (PGN or moves) and finds the inaccuracies, mistakes
  and blunders, each with the evaluation before and after and the better line; accuracy per
  player, opening, evaluation after every move. Reports progress and can be cancelled.
- `play_moves`: plays moves from the start or from a FEN and returns the resulting position.
- Prompts: `review_my_game`, `explain_position`, `learn_opening`.
- Resources: `chess://openings` (families) and `chess://openings/{eco}` (all lines of an ECO code).
- `lookup_opening` accepts a whole PGN.

Changed:

- Three tools were renamed so that every name starts with a verb: `legal_moves` is now
  `list_legal_moves`, `opening_lookup` is `lookup_opening` and `board_svg` is `draw_board`.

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
