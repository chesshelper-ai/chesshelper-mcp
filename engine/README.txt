Stockfish 19.0.2 (stockfish.js, lite single-threaded WebAssembly build)
==========================================================================

These files are the unmodified release assets of stockfish.js v19.0.2:
  stockfish-19-lite-single.js
  stockfish-19-lite-single.wasm

Stockfish is free software licensed under the GNU General Public License,
version 3 (see COPYING.txt in this directory). chesshelper-mcp runs it as a
separate Node.js process (`node stockfish-19-lite-single.js`, the build's own
command-line entry point) and talks to it only over the UCI protocol.
package.json in this directory only marks the files as CommonJS, so Node runs
the build unchanged inside this ES-module package.

Complete corresponding source code
----------------------------------
- Our mirror of the exact source we ship (tag v19.0.2):
  https://github.com/chesshelper-ai/stockfish.js/tree/v19.0.2
- stockfish.js upstream (the WebAssembly port):
  https://github.com/nmrugg/stockfish.js
- Stockfish upstream:
  https://github.com/official-stockfish/Stockfish

Build instructions are in the README of the stockfish.js repository.
If a link stops working, email support@chesshelper.ai and we will send you
the source.

sha256:
  stockfish-19-lite-single.js    2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c
  stockfish-19-lite-single.wasm  ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de

Vendored by scripts/vendor-stockfish.sh (sha256-pinned).
