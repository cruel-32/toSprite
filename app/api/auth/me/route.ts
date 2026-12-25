import { NextRequest, NextResponse } from 'next/server'
import { getCurrentOperator } from '@/lib/auth'
import { MAX_FILE_SIZE } from '@/lib/utils'

export async function GET(request: NextRequest) {
  const operator = getCurrentOperator(request)
  const configuredMax = Number(process.env.MAX_FILE_SIZE) || MAX_FILE_SIZE

  return NextResponse.json({
    authenticated: Boolean(operator),
    operator,
    maxFileSize: operator ? null : configuredMax,
  })
}
