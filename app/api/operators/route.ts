import { NextRequest, NextResponse } from 'next/server'
import { getCurrentOperator } from '@/lib/auth'
import { listOperators, removeOperator, upsertOperator } from '@/lib/db'

export async function GET(request: NextRequest) {
  const operator = getCurrentOperator(request)
  if (!operator) {
    return NextResponse.json(
      { success: false, error: '운영자 로그인이 필요해요.' },
      { status: 401 }
    )
  }

  return NextResponse.json({
    success: true,
    operators: listOperators(),
  })
}

export async function POST(request: NextRequest) {
  const current = getCurrentOperator(request)
  if (!current) {
    return NextResponse.json(
      { success: false, error: '운영자 로그인이 필요해요.' },
      { status: 401 }
    )
  }

  try {
    const body = await request.json()
    const email = typeof body?.email === 'string' ? body.email.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!email || !password || password.length < 4) {
      return NextResponse.json(
        { success: false, error: '이메일과 4자 이상의 비밀번호를 입력해주세요.' },
        { status: 400 }
      )
    }

    const saved = upsertOperator(email, password)
    return NextResponse.json({
      success: true,
      operator: saved,
      operators: listOperators(),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '운영자 등록에 실패했어요.'
    return NextResponse.json(
      { success: false, error: message },
      { status: 400 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const current = getCurrentOperator(request)
  if (!current) {
    return NextResponse.json(
      { success: false, error: '운영자 로그인이 필요해요.' },
      { status: 401 }
    )
  }

  try {
    const body = await request.json()
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''

    if (!email) {
      return NextResponse.json(
        { success: false, error: '삭제할 이메일을 입력해주세요.' },
        { status: 400 }
      )
    }

    if (email === current.email.toLowerCase()) {
      return NextResponse.json(
        { success: false, error: '현재 로그인된 본인의 계정은 삭제할 수 없어요.' },
        { status: 400 }
      )
    }

    const removed = removeOperator(email)
    if (!removed) {
      return NextResponse.json(
        { success: false, error: '해당 운영자 계정을 찾을 수 없어요.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      operators: listOperators(),
    })
  } catch (error) {
    console.error('Operator delete error:', error)
    return NextResponse.json(
      { success: false, error: '운영자 삭제에 실패했어요.' },
      { status: 500 }
    )
  }
}
