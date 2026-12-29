#!/usr/bin/env node
/**
 * chesshelper-mcp: MCP server over stdio. stdout carries the protocol, so
 * anything for people goes to stderr.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { shutdownEngine } from './engine/analyze.js'
import { createServer } from './server.js'

const server = createServer()

let closing = false
function shutdown(code = 0): void {
  if (closing) return
  closing = true
  shutdownEngine()
  void server.close().finally(() => process.exit(code))
}

process.stdin.on('end', () => shutdown(0))
process.stdin.on('close', () => shutdown(0))
process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
// Leave no engine process behind, however we exit.
process.on('exit', () => shutdownEngine())

try {
  await server.connect(new StdioServerTransport())
} catch (err) {
  console.error('chesshelper-mcp failed to start:', err)
  process.exit(1)
}
