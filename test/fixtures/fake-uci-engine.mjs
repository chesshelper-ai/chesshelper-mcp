// A minimal UCI engine for tests. The first process started with a given
// marker path answers the start-up `isready` and then hangs on every later
// one (an engine that stops responding); later processes behave normally and
// always play e2e4. The marker file holds the hung process's pid.
import { existsSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const marker = process.argv[2]
const hangs = !existsSync(marker)
if (hangs) writeFileSync(marker, String(process.pid))

let readyCount = 0
const say = (line) => process.stdout.write(line + '\n')

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const cmd = line.trim()
    if (cmd === 'uci') {
      say('id name FakeFish')
      say('uciok')
    } else if (cmd === 'isready') {
      readyCount++
      if (!hangs || readyCount === 1) say('readyok')
    } else if (cmd.startsWith('go')) {
      say('info depth 1 seldepth 1 multipv 1 score cp 10 nodes 20 nps 20000 time 1 pv e2e4')
      say('bestmove e2e4')
    } else if (cmd === 'quit') {
      process.exit(0)
    }
  })
  .on('close', () => process.exit(0))
