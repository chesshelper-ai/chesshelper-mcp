# chesshelper-mcp

An [MCP](https://modelcontextprotocol.io) server that gives AI assistants a chess toolbox:
**Stockfish 19 analysis**, FEN validation, legal moves, opening names and SVG board diagrams.

Everything runs on your machine. The engine is a bundled WebAssembly build of Stockfish 19,
so there is nothing else to install, no API key and no network access.

Works with Claude Desktop, Claude Code, Cursor, VS Code, Windsurf and any other MCP client
that supports stdio servers. Requires Node.js 20 or newer.

> **Fair play:** this is for analysis and study. Using engine help in games against other
> people breaks Chess.com and Lichess rules.

## Try it on Glama

[![chesshelper-ai/chesshelper-mcp MCP server](https://glama.ai/mcp/servers/chesshelper-ai/chesshelper-mcp/badges/score.svg)](https://glama.ai/mcp/servers/chesshelper-ai/chesshelper-mcp)

On the [Glama listing](https://glama.ai/mcp/servers/chesshelper-ai/chesshelper-mcp) you can browse the
tools, see the quality score and try the server in the MCP Inspector before installing it.

## Tools

| Tool | What it does |
| --- | --- |
| `analyze_position` | Best move (UCI + SAN), evaluation from White's point of view (centipawns or mate), top lines in SAN, depth reached. Stockfish 19, local. |
| `validate_fen` | Checks a FEN and returns a stable error code and message, or the normalized FEN. |
| `legal_moves` | Every legal move in SAN and UCI, plus check, checkmate, stalemate and draw flags. |
| `opening_lookup` | ECO code and opening name for a FEN or a move sequence (lichess `chess-openings` dataset), with a link to a guide when one exists. |
| `board_svg` | SVG diagram of a position, optionally flipped and with move arrows. |

Every tool is read-only and returns both a short text answer and structured JSON
(`structuredContent`, described by each tool's `outputSchema`).

## Install

The server is started with `npx -y chesshelper-mcp`. Add it to your client:

### Claude Code

```sh
claude mcp add chesshelper -- npx -y chesshelper-mcp
```

### Claude Desktop

Settings → Developer → Edit Config, then add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "chesshelper": {
      "command": "npx",
      "args": ["-y", "chesshelper-mcp"]
    }
  }
}
```

Restart Claude Desktop.

### Cursor

`~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "chesshelper": {
      "command": "npx",
      "args": ["-y", "chesshelper-mcp"]
    }
  }
}
```

### VS Code

```sh
code --add-mcp '{"name":"chesshelper","command":"npx","args":["-y","chesshelper-mcp"]}'
```

or add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "chesshelper": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "chesshelper-mcp"]
    }
  }
}
```

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "chesshelper": {
      "command": "npx",
      "args": ["-y", "chesshelper-mcp"]
    }
  }
}
```

### Other clients

Any MCP client that supports stdio: command `npx`, arguments `-y chesshelper-mcp`.
To pin a version, use `chesshelper-mcp@0.1.0`.

**Windows:** if your client cannot find `npx`, use `"command": "cmd"` with
`"args": ["/c", "npx", "-y", "chesshelper-mcp"]`.

## Example prompts

- "What's the best move here? `r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3`"
- "Show me the top 3 lines for Black in this position, and draw the board with the best move as an arrow."
- "Which opening is 1. d4 Nf6 2. c4 e6 3. Nc3 Bb4?"
- "Is this FEN valid? If not, what's wrong with it?"
- "List all legal moves for White and tell me which ones give check."

## Tool reference

FEN inputs may leave out the halfmove and fullmove counters (`... w KQkq -` is accepted
and completed with `0 1`). Like Stockfish 19, the server drops castling rights whose king or
rook has left its square and en passant squares that no pawn can use; the `notes` field says
when it did.

### `analyze_position`

| Argument | Type | Default | Notes |
| --- | --- | --- | --- |
| `fen` | string | (required) | Position to analyze. |
| `depth` | integer 1–30 | 18 | Search depth in plies. |
| `movetime_ms` | integer 50–10000 | | Search time. Alone, it replaces the default depth; with `depth`, whichever comes first. |
| `multipv` | integer 1–5 | 1 | Number of lines. |

```json
{ "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1" }
```

```text
Position (white to move): 6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1
Best move: Rd8# (d1d8)
Evaluation: #1 (White mates in 1)
Depth 18, 360 nodes, 4 ms, Stockfish 19 Lite WASM (bundled, runs locally)
Line: 1. Rd8#
```

Structured output (abridged):

```json
{
  "best_move": { "uci": "d1d8", "san": "Rd8#" },
  "evaluation": { "mate": 1, "text": "#1", "white_win_chance": 100 },
  "lines": [{ "rank": 1, "evaluation": { "mate": 1, "text": "#1", "white_win_chance": 100 },
              "depth": 18, "san": ["Rd8#"], "uci": ["d1d8"], "text": "1. Rd8#" }],
  "depth": 18,
  "side_to_move": "white",
  "stopped_by_time_limit": false
}
```

`evaluation.cp` is in centipawns and `evaluation.mate` counts moves to mate, both from
White's point of view: positive favors White, negative favors Black. `white_win_chance`
uses the Lichess win% formula. Lines are cut to 16 plies. Positions that are already
checkmate or stalemate return `game_over` without a search.

On a typical laptop the default depth 18 takes well under a second in most positions;
depth 30 can take 10–60 seconds. A search is always stopped after `STOCKFISH_MAX_TIME_MS`
(default 30 s) and returns what it found, with `stopped_by_time_limit: true`.

### `validate_fen`

```json
{ "fen": "4k3/8/8/8/8/8/4R3/4K3 w - - 0 1" }
```

```json
{ "valid": false, "code": "idle_king_in_check",
  "message": "Illegal position: side not to move is in check", "notes": [] }
```

Codes: `ok`, `fen_fields`, `fen_placement`, `fen_active_color`, `fen_castling`,
`fen_en_passant`, `fen_halfmove`, `fen_fullmove`, `king_count`, `pawn_back_rank`,
`too_many_pieces`, `too_many_majors`, `halfmove_range`, `fullmove_range`,
`idle_king_in_check`, `fen_rejected`. The position checks match the ones on which
Stockfish 19 refuses a position. A valid FEN also returns `normalized_fen`,
`side_to_move`, `in_check` and `legal_move_count`.

### `legal_moves`

```json
{ "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }
```

Returns `count`, parallel `san` and `uci` lists (`["a3", "a4", ...]`, `["a2a3", "a2a4", ...]`),
and `in_check`, `checkmate`, `stalemate`, `insufficient_material`, `fifty_move_rule`,
`game_over`.

### `opening_lookup`

Give either `fen` or `moves` (SAN or UCI, move numbers optional).

```json
{ "moves": "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6" }
```

```text
B90 Sicilian Defense: Najdorf Variation
Moves: 1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6
Guide: https://chesshelper.ai/openings/sicilian-defense
```

Positions are matched exactly, so transpositions are recognized. For a move sequence the
deepest named position along the way is returned, with `matched_plies` and `total_plies`.
`guide_url` links to the free [chesshelper.ai opening guides](https://chesshelper.ai/openings)
for the 24 openings they cover.

### `board_svg`

| Argument | Type | Default | Notes |
| --- | --- | --- | --- |
| `fen` | string | (required) | A FEN or just its piece placement field. The position need not be legal. |
| `orientation` | `white` \| `black` | `white` | Side at the bottom. |
| `arrows` | string[] (max 10) | | UCI moves such as `"e2e4"`. The first is cyan with its squares highlighted, the rest amber. |
| `size` | integer 120–1600 | 400 | Width and height in pixels. |
| `coordinates` | boolean | true | Draw a–h and 1–8. |

Returns the SVG markup as text and as `structuredContent.svg`.

## Configuration

All optional, set as environment variables in the client config (`"env": { ... }`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STOCKFISH_PATH` | | Path to a native Stockfish binary to use instead of the bundled engine. |
| `STOCKFISH_THREADS` | 1 | Search threads (native engine only; the bundled build is single-threaded). |
| `STOCKFISH_HASH_MB` | 64 | Hash table size. |
| `STOCKFISH_MAX_TIME_MS` | 30000 | Wall-clock cap for one search (1000–600000). |

### Bundled engine or your own Stockfish?

The bundled engine is the "lite" single-threaded WebAssembly build of Stockfish 19 from
[stockfish.js](https://github.com/nmrugg/stockfish.js). It runs anywhere Node.js runs,
needs no install and searches about 1 million positions per second on a modern laptop.
"Lite" means a smaller neural network than the full Stockfish release: a bit weaker, still
far stronger than any human player.

For deeper analysis, install [Stockfish](https://stockfishchess.org/download/) and point the
server at it. A native build uses the full network, all your CPU cores and is several times
faster:

```json
{
  "mcpServers": {
    "chesshelper": {
      "command": "npx",
      "args": ["-y", "chesshelper-mcp"],
      "env": { "STOCKFISH_PATH": "/opt/homebrew/bin/stockfish", "STOCKFISH_THREADS": "4" }
    }
  }
}
```

## Privacy

The server makes no network requests and collects nothing. Positions, moves and results
stay on your machine. (Only `npx` itself contacts the npm registry, to download the package.)

## How it works

- The engine runs as a child process (`node stockfish-19-lite-single.js`, the build's own
  command-line entry point) and the server talks to it over the UCI protocol. One engine
  process is started on first use and reused; it exits with the server.
- Move generation and SAN use [chess.js](https://github.com/jhlywa/chess.js).
- Opening names come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings),
  pre-indexed by position.
- FEN validation and board rendering are the same code that powers the free
  [chess move calculator](https://chesshelper.ai/tools/chess-move-calculator) on chesshelper.ai.

## Development

```sh
npm install
npm test            # builds, then runs unit tests and an end-to-end stdio test
npm run typecheck
npm run inspector   # opens the MCP Inspector against dist/index.js
```

`npm run build:openings` regenerates `data/openings.tsv` from `vendor/chess-openings/`, and
`npm run vendor:stockfish` re-downloads the engine (sha256-pinned).

## License

GPL-3.0-or-later (see [LICENSE](LICENSE)), because the bundled Stockfish is GPL-3.0.

Third-party components ([details](THIRD_PARTY_NOTICES.md)):

- [Stockfish](https://github.com/official-stockfish/Stockfish) 19 by the Stockfish developers, GPL-3.0.
- [stockfish.js](https://github.com/nmrugg/stockfish.js) v19.0.2 (WebAssembly port), GPL-3.0. The exact
  source of the bundled build is mirrored at [chesshelper-ai/stockfish.js@v19.0.2](https://github.com/chesshelper-ai/stockfish.js/tree/v19.0.2).
- [chess.js](https://github.com/jhlywa/chess.js) by Jeff Hlywa, BSD-2-Clause.
- [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), CC0 1.0.
- Cburnett chess pieces by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett), GPL-2.0-or-later.
- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), MIT.

Made by [ChessHelper.ai](https://chesshelper.ai) (RankRolo Limited).
