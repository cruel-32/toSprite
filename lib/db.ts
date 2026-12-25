import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const DEFAULT_OPERATOR_EMAIL = 'cshee8508@gmail.com'

export interface OperatorRecord {
  id: number
  email: string
  password_hash: string | null
  created_at: string
}

let dbInstance: DatabaseSync | null = null
let dbPathLoaded: string | null = null

export function getDbPath(): string {
  return process.env.DB_PATH || path.join(process.cwd(), 'data', 'tosprite.db')
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, expectedHex] = parts
  const expected = Buffer.from(expectedHex, 'hex')
  const actual = scryptSync(password, salt, expected.length)
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

function seedDefaultOperators(db: DatabaseSync) {
  const rawEmails = process.env.OPERATOR_EMAILS || DEFAULT_OPERATOR_EMAIL
  const emails = rawEmails
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

  if (!emails.includes(DEFAULT_OPERATOR_EMAIL)) {
    emails.unshift(DEFAULT_OPERATOR_EMAIL)
  }

  const defaultPassword = process.env.OPERATOR_PASSWORD?.trim() || ''
  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO operators (email, password_hash) VALUES (?, ?)'
  )
  const updateEmptyPwStmt = db.prepare(
    'UPDATE operators SET password_hash = ? WHERE email = ? AND password_hash IS NULL'
  )

  for (const email of emails) {
    const hash = defaultPassword ? hashPassword(defaultPassword) : null
    insertStmt.run(email, hash)
    if (hash) {
      updateEmptyPwStmt.run(hash, email)
    }
  }
}

export function getDb(): DatabaseSync {
  const targetPath = getDbPath()
  if (dbInstance && dbPathLoaded === targetPath) {
    return dbInstance
  }

  mkdirSync(path.dirname(targetPath), { recursive: true })
  const db = new DatabaseSync(targetPath)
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

    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `)

  seedDefaultOperators(db)

  dbInstance = db
  dbPathLoaded = targetPath
  return db
}

export function listOperators(): Array<{ id: number; email: string; hasPassword: boolean; createdAt: string }> {
  const db = getDb()
  const rows = db
    .prepare('SELECT id, email, password_hash, created_at FROM operators ORDER BY id ASC')
    .all() as unknown as OperatorRecord[]

  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    hasPassword: Boolean(row.password_hash),
    createdAt: row.created_at,
  }))
}

export function findOperatorByEmail(email: string): OperatorRecord | null {
  const db = getDb()
  const row = db
    .prepare('SELECT id, email, password_hash, created_at FROM operators WHERE email = ? COLLATE NOCASE')
    .get(email.trim().toLowerCase()) as unknown as OperatorRecord | undefined
  return row ?? null
}

export function upsertOperator(email: string, password?: string): { id: number; email: string } {
  const normalized = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('올바른 이메일 형식이 아니에요.')
  }

  const db = getDb()
  const passwordHash = password ? hashPassword(password) : null
  const existing = findOperatorByEmail(normalized)

  if (existing) {
    if (passwordHash) {
      db.prepare('UPDATE operators SET password_hash = ? WHERE id = ?').run(passwordHash, existing.id)
    }
    return { id: existing.id, email: existing.email }
  }

  const result = db
    .prepare('INSERT INTO operators (email, password_hash) VALUES (?, ?)')
    .run(normalized, passwordHash)

  return { id: Number(result.lastInsertRowid), email: normalized }
}

export function removeOperator(email: string): boolean {
  const db = getDb()
  const result = db
    .prepare('DELETE FROM operators WHERE email = ? COLLATE NOCASE')
    .run(email.trim().toLowerCase())
  return Number(result.changes) > 0
}
