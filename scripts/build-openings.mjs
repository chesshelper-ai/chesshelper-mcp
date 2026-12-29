#!/usr/bin/env node
// Builds data/openings.tsv (eco, name, pgn, epd) from the vendored
// lichess-org/chess-openings TSVs in vendor/chess-openings/ (CC0).
//
// The epd column is the first four FEN fields after the same normalization the
// server applies to user input (src/chess/fen-core.ts normalizeFen), so a FEN
// lookup is a plain string match. Run `npm run build` first: this script uses
// the compiled fen-core from dist/.
//
// Usage: npm run build:openings
import { readFileSync, writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { normalizeFen } from '../dist/chess/fen-core.js'

const root = new URL('..', import.meta.url)
const files = ['a', 'b', 'c', 'd', 'e'].map((f) => new URL(`vendor/chess-openings/${f}.tsv`, root))

const rows = []
for (const file of files) {
  const [header, ...lines] = readFileSync(file, 'utf8').trim().split(/\r?\n/)
  if (header !== 'eco\tname\tpgn') throw new Error(`Unexpected header in ${file.pathname}: ${header}`)
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t')
    const chess = new Chess()
    chess.loadPgn(pgn)
    const epd = normalizeFen(chess.fen()).split(' ').slice(0, 4).join(' ')
    rows.push({ eco, name, pgn, epd })
  }
}

// lichess-org/chess-openings keeps one entry per position; check, so a FEN
// lookup can never be ambiguous.
const seen = new Map()
for (const row of rows) {
  const prev = seen.get(row.epd)
  if (prev) throw new Error(`Duplicate position: "${prev.name}" (${prev.pgn}) and "${row.name}" (${row.pgn})`)
  seen.set(row.epd, row)
}

const out = ['eco\tname\tpgn\tepd', ...rows.map((r) => [r.eco, r.name, r.pgn, r.epd].join('\t'))].join('\n') + '\n'
writeFileSync(new URL('data/openings.tsv', root), out)
console.log(`Wrote data/openings.tsv: ${rows.length} openings`)
