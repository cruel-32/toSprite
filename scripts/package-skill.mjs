import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { zipSync } from 'fflate'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skill = await readFile(path.join(root, 'skills/tosprite/SKILL.md'))
const output = path.join(root, 'public/downloads')
await mkdir(path.join(output, 'tosprite'), { recursive: true })
await writeFile(path.join(output, 'tosprite/SKILL.md'), skill)
await writeFile(path.join(output, 'tosprite-skill.zip'), zipSync({ 'tosprite/SKILL.md': skill }))
console.log('Packaged toSprite Skill for web download')
