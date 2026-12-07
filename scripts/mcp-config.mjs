import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const env = {
  TOSPRITE_INPUT_ROOT: path.resolve(process.env.TOSPRITE_INPUT_ROOT || root),
  TOSPRITE_OUTPUT_DIR: path.resolve(process.env.TOSPRITE_OUTPUT_DIR || path.join(root, '.tosprite-mcp')),
}
for (const key of ['FFMPEG_PATH', 'FFPROBE_PATH']) {
  if (process.env[key]) env[key] = path.resolve(process.env[key])
}
const json = JSON.stringify({ mcpServers: { tosprite: {
  command: process.execPath,
  args: [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'mcp', 'index.ts')],
  env,
} } }, null, 2) + '\n'
if (process.argv[2] === '--output' && process.argv[3]) {
  const destination = path.resolve(process.argv[3])
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, json)
  console.error(`MCP config written to ${destination}`)
} else if (process.argv.length > 2) {
  throw new Error('Usage: pnpm mcp:config [--output path.json]')
} else process.stdout.write(json)
