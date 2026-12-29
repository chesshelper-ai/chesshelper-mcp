# Third-party notices

chesshelper-mcp is licensed under the GNU General Public License v3.0 or later
(`LICENSE`). It includes or depends on the following components.

## Included in this package

### Stockfish 19 (stockfish.js v19.0.2, lite single-threaded WebAssembly build)

- Files: `engine/stockfish-19-lite-single.js`, `engine/stockfish-19-lite-single.wasm`
  (unmodified release assets; sha256 in `engine/README.txt`)
- License: GNU General Public License v3.0 (`engine/COPYING.txt`)
- Copyright: Stockfish (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other
  contributors (see the AUTHORS file of Stockfish). Stockfish.js 19 (c) 2026 Chess.com, LLC.
  NNUE network by Chris Bao (sscg13).
- Complete corresponding source:
  - our mirror of the exact source shipped: https://github.com/chesshelper-ai/stockfish.js/tree/v19.0.2
  - stockfish.js upstream: https://github.com/nmrugg/stockfish.js
  - Stockfish upstream: https://github.com/official-stockfish/Stockfish
  - If a link stops working, email support@chesshelper.ai and we will send you the source.

The engine runs as a separate process and is used only through the UCI protocol.

### lichess-org/chess-openings

- Files: `data/openings.tsv` (derived: ECO code, name and moves from the dataset plus a
  computed position key), `vendor/chess-openings/` in the source repository
- Source: https://github.com/lichess-org/chess-openings (commit `48a8c0e733facfdc9a3723fe882e51ec28014074`)
- License: CC0 1.0 Universal (`data/CHESS-OPENINGS-LICENSE.txt`)

### Cburnett chess pieces

- File: `dist/board/pieces-data.js` (from `src/board/pieces-data.ts`)
- Author: Colin M.L. Burnett (https://en.wikipedia.org/wiki/User:Cburnett)
- License: GPL-2.0-or-later, as distributed by Lichess in lila's `public/piece/cburnett`
  (https://github.com/lichess-org/lila/blob/master/COPYING.md). Wikimedia Commons also
  offers the set under GFDL and BSD terms. Used here under GPL-2.0-or-later, as part of a
  GPL-3.0-or-later work.

### chesshelper.ai code

FEN validation (`src/chess/fen-core.ts`), UCI parsing, evaluation helpers and the SVG
board renderer come from chesshelper.ai and are published here by their owner, RankRolo
Limited, under GPL-3.0-or-later.

## npm dependencies (installed separately)

| Package | License | Source |
| --- | --- | --- |
| chess.js | BSD-2-Clause, Copyright (c) Jeff Hlywa | https://github.com/jhlywa/chess.js |
| @modelcontextprotocol/sdk | MIT | https://github.com/modelcontextprotocol/typescript-sdk |
| zod | MIT | https://github.com/colinhacks/zod |

Their transitive dependencies are under MIT, ISC, BSD-2-Clause and BSD-3-Clause licenses.
