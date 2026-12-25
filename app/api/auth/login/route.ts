import { NextRequest, NextResponse } from 'next/server'
import {
  authenticateOperator,
  createOperatorSession,
  setSessionCookie,
} from '@/lib/auth'
import { findOperatorByEmail } from '@/lib/db'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const email = typeof body?.email === 'string' ? body.email.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: '이메일과 비밀번호를 입력해주세요.' },
        { status: 400 }
      )
    }

    const existing = findOperatorByEmail(email)
    if (existing && !existing.password_hash) {
      return NextResponse.json(
        {
          success: false,
          error: '아직 운영자 비밀번호가 설정되지 않았어요. 서버 .env의 OPERATOR_PASSWORD 또는 pnpm operator:add 명령으로 비밀번호를 설정해주세요.',
        },
        { status: 403 }
      )
    }

    const operator = authenticateOperator(email, password)
    if (!operator) {
      return NextResponse.json(
        { success: false, error: '이메일 또는 비밀번호가 올바르지 않아요.' },
        { status: 401 }
      )
    }

    const { token, expiresAt } = createOperatorSession(operator.id)
    const response = NextResponse.json({
      success: true,
      operator,
      maxFileSize: null,
    })
    setSessionCookie(response, token, expiresAt)
    return response
  } catch (error) {
    console.error('Operator login error:', error)
    return NextResponse.json(
      { success: false, error: '로그인에 실패했어요.' },
      { status: 500 }
    )
  }
}
