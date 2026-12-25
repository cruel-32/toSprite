import { NextRequest, NextResponse } from 'next/server'
import {
  clearSessionCookie,
  deleteOperatorSession,
  OPERATOR_SESSION_COOKIE,
} from '@/lib/auth'

export async function POST(request: NextRequest) {
  const token = request.cookies.get(OPERATOR_SESSION_COOKIE)?.value
  if (token) {
    deleteOperatorSession(token)
  }
  const response = NextResponse.json({ success: true })
  clearSessionCookie(response)
  return response
}
