import { createHash, randomBytes } from 'node:crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { findOperatorByEmail, getDb, verifyPassword } from './db'

export const OPERATOR_SESSION_COOKIE = 'tosprite_operator_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

export interface AuthenticatedOperator {
  id: number
  email: string
}

function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function authenticateOperator(email: string, password: string): AuthenticatedOperator | null {
  const operator = findOperatorByEmail(email)
  if (!operator || !operator.password_hash) {
    return null
  }
  if (!verifyPassword(password, operator.password_hash)) {
    return null
  }
  return { id: operator.id, email: operator.email }
}

export function createOperatorSession(operatorId: number): { token: string; expiresAt: number } {
  const db = getDb()
  const now = Date.now()
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)

  const token = randomBytes(32).toString('hex')
  const tokenHash = hashSessionToken(token)
  const expiresAt = now + SESSION_TTL_MS

  db.prepare('INSERT INTO sessions (token_hash, operator_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    operatorId,
    expiresAt
  )

  return { token, expiresAt }
}

export function deleteOperatorSession(token: string): void {
  if (!token) return
  const db = getDb()
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token))
}

export function getOperatorFromToken(token: string | undefined): AuthenticatedOperator | null {
  if (!token) return null
  const db = getDb()
  const now = Date.now()
  const row = db
    .prepare(`
      SELECT o.id, o.email
      FROM sessions s
      JOIN operators o ON o.id = s.operator_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `)
    .get(hashSessionToken(token), now) as unknown as AuthenticatedOperator | undefined

  return row ?? null
}

export function getCurrentOperator(request: NextRequest): AuthenticatedOperator | null {
  const token = request.cookies.get(OPERATOR_SESSION_COOKIE)?.value
  return getOperatorFromToken(token)
}

export function setSessionCookie(response: NextResponse, token: string, expiresAt: number): void {
  response.cookies.set(OPERATOR_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
    path: '/',
    expires: new Date(expiresAt),
  })
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(OPERATOR_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
    path: '/',
    maxAge: 0,
  })
}
