import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync } from 'node:crypto'

const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'tosprite.db')
mkdirSync(path.dirname(dbPath), { recursive: true })
const db = new DatabaseSync(dbPath)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')
db.exec(`
  CREATE TABLE IF NOT EXISTS operators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    operator_id INTEGER NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`)

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

const [command, emailArg, passwordArg] = process.argv.slice(2)

if (command === 'add') {
  const email = (emailArg || '').trim().toLowerCase()
  const password = passwordArg || ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: node scripts/operator.mjs add <email> <password>')
    process.exit(1)
  }
  if (password.length < 4) {
    console.error('Password must be at least 4 characters.')
    process.exit(1)
  }
  const hash = hashPassword(password)
  const existing = db.prepare('SELECT id FROM operators WHERE email = ? COLLATE NOCASE').get(email)
  if (existing) {
    db.prepare('UPDATE operators SET password_hash = ? WHERE id = ?').run(hash, existing.id)
    console.log(`Updated operator password for ${email} (db: ${dbPath})`)
  } else {
    db.prepare('INSERT INTO operators (email, password_hash) VALUES (?, ?)').run(email, hash)
    console.log(`Added operator ${email} (db: ${dbPath})`)
  }
} else if (command === 'remove') {
  const email = (emailArg || '').trim().toLowerCase()
  if (!email) {
    console.error('Usage: node scripts/operator.mjs remove <email>')
    process.exit(1)
  }
  const res = db.prepare('DELETE FROM operators WHERE email = ? COLLATE NOCASE').run(email)
  console.log(res.changes > 0 ? `Removed operator ${email}` : `Operator not found: ${email}`)
} else if (command === 'list') {
  const rows = db.prepare('SELECT id, email, password_hash IS NOT NULL AS has_password, created_at FROM operators ORDER BY id ASC').all()
  if (rows.length === 0) {
    console.log('No operators registered.')
  } else {
    for (const row of rows) {
      console.log(`#${row.id} ${row.email} (password: ${row.has_password ? 'set' : 'not set'}, created: ${row.created_at})`)
    }
  }
} else {
  console.error('Usage:\n  node scripts/operator.mjs add <email> <password>\n  node scripts/operator.mjs list\n  node scripts/operator.mjs remove <email>')
  process.exit(1)
}
