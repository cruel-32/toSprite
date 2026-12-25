import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const execFileAsync = promisify(execFile)

test('operator CLI adds, lists, updates, and removes operators in SQLite DB', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tosprite-op-test-'))
  const dbPath = path.join(dir, 'tosprite.db')
  const env = { ...process.env, DB_PATH: dbPath }

  try {
    const added = await execFileAsync(process.execPath, ['scripts/operator.mjs', 'add', 'cshee8508@gmail.com', 'secret123'], { env })
    assert.match(added.stdout, /Added operator cshee8508@gmail\.com/)

    const listed = await execFileAsync(process.execPath, ['scripts/operator.mjs', 'list'], { env })
    assert.match(listed.stdout, /cshee8508@gmail\.com \(password: set/)

    const updated = await execFileAsync(process.execPath, ['scripts/operator.mjs', 'add', 'cshee8508@gmail.com', 'newpass456'], { env })
    assert.match(updated.stdout, /Updated operator password for cshee8508@gmail\.com/)

    const db = new DatabaseSync(dbPath)
    const row = db.prepare('SELECT email, password_hash FROM operators WHERE email = ?').get('cshee8508@gmail.com')
    assert.equal(row.email, 'cshee8508@gmail.com')
    assert.ok(String(row.password_hash).startsWith('scrypt$'))
    db.close()

    const removed = await execFileAsync(process.execPath, ['scripts/operator.mjs', 'remove', 'cshee8508@gmail.com'], { env })
    assert.match(removed.stdout, /Removed operator cshee8508@gmail\.com/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
