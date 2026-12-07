import path from 'node:path'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { SpriteService } from './service'
import { createServer } from './server'

// stdout is exclusively MCP JSON-RPC. Diagnostics belong on stderr.
const root = path.resolve(process.env.TOSPRITE_INPUT_ROOT || process.cwd())
const output = path.resolve(process.env.TOSPRITE_OUTPUT_DIR || path.join(root, '.tosprite-mcp'))
const service = new SpriteService(root, output)
createServer(service).connect(new StdioServerTransport()).catch(error => {
  console.error('toSprite MCP startup failed:', error)
  process.exitCode = 1
})
