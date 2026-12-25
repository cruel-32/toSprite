"use client"

import React, { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, LogIn, LogOut, Trash2, UserPlus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useOperatorAuth } from '@/components/operator-auth-provider'

interface OperatorListItem {
  id: number
  email: string
  hasPassword: boolean
  createdAt: string
}

export function OperatorAuthNav() {
  const { operator, isOperator, refresh } = useOperatorAuth()
  const [open, setOpen] = useState(false)

  // Login form state
  const [email, setEmail] = useState('cshee8508@gmail.com')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Operator management state
  const [operators, setOperators] = useState<OperatorListItem[]>([])
  const [newEmail, setNewEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [manageMsg, setManageMsg] = useState<string | null>(null)
  const [manageError, setManageError] = useState<string | null>(null)

  const loadOperators = useCallback(async () => {
    if (!isOperator) return
    try {
      const res = await fetch('/api/operators', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      if (data.success && Array.isArray(data.operators)) {
        setOperators(data.operators)
      }
    } catch {
      // Ignore fetch errors
    }
  }, [isOperator])

  useEffect(() => {
    if (open && isOperator) {
      void loadOperators()
    }
  }, [open, isOperator, loadOperators])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setError(data.error || '로그인에 실패했어요.')
        return
      }
      setPassword('')
      await refresh()
    } catch {
      setError('로그인 요청에 실패했어요.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLogout = async () => {
    setSubmitting(true)
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
      setOperators([])
      await refresh()
      setOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddOperator = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setManageError(null)
    setManageMsg(null)
    try {
      const res = await fetch('/api/operators', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail, password: newPassword }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setManageError(data.error || '운영자 등록에 실패했어요.')
        return
      }
      setNewEmail('')
      setNewPassword('')
      setManageMsg('운영자 계정이 저장됐어요.')
      if (Array.isArray(data.operators)) setOperators(data.operators)
    } catch {
      setManageError('운영자 등록 요청에 실패했어요.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRemoveOperator = async (targetEmail: string) => {
    setSubmitting(true)
    setManageError(null)
    setManageMsg(null)
    try {
      const res = await fetch('/api/operators', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setManageError(data.error || '운영자 삭제에 실패했어요.')
        return
      }
      if (Array.isArray(data.operators)) setOperators(data.operators)
    } catch {
      setManageError('운영자 삭제 요청에 실패했어요.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {isOperator && operator ? (
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
            <ShieldCheck className="w-3.5 h-3.5 text-primary" />
            <span>{operator.email}</span>
            <span className="text-muted-foreground">· 무제한</span>
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground">
            <LogIn className="w-3.5 h-3.5" />
            <span>운영자 로그인</span>
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        {!isOperator ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div className="space-y-1">
              <h3 className="font-medium text-sm">운영자 로그인</h3>
              <p className="text-xs text-muted-foreground">
                DB에 등록된 운영자 계정으로 로그인하면 업로드 용량 및 프레임 수 제한이 해제됩니다.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-email" className="text-xs">이메일</Label>
              <Input
                id="operator-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cshee8508@gmail.com"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-password" className="text-xs">비밀번호</Label>
              <Input
                id="operator-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호 입력"
                required
              />
            </div>
            {error && (
              <p className="text-xs text-destructive">{error}</p>
            )}
            <Button type="submit" size="sm" className="w-full" disabled={submitting}>
              {submitting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
              로그인
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{operator?.email}</p>
                <p className="text-xs text-muted-foreground">운영자 모드 · 용량/프레임 제한 없음</p>
              </div>
              <Button variant="outline" size="sm" onClick={handleLogout} disabled={submitting}>
                <LogOut className="w-3.5 h-3.5 mr-1" />
                로그아웃
              </Button>
            </div>

            <div className="border-t pt-3 space-y-2">
              <p className="text-xs font-medium">등록된 운영자 계정 (DB)</p>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {operators.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs py-1 px-2 rounded bg-muted/50">
                    <span className="truncate">{item.email}</span>
                    {item.email.toLowerCase() !== operator?.email.toLowerCase() && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOperator(item.email)}
                        disabled={submitting}
                        className="text-muted-foreground hover:text-destructive ml-2"
                        title="운영자 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddOperator} className="border-t pt-3 space-y-2">
              <p className="text-xs font-medium flex items-center gap-1">
                <UserPlus className="w-3.5 h-3.5" />
                운영자 계정 추가 / 비밀번호 변경
              </p>
              <Input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="operator@example.com"
                className="h-8 text-xs"
                required
              />
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="비밀번호 (4자 이상)"
                className="h-8 text-xs"
                minLength={4}
                required
              />
              {manageError && <p className="text-xs text-destructive">{manageError}</p>}
              {manageMsg && <p className="text-xs text-green-600 dark:text-green-400">{manageMsg}</p>}
              <Button type="submit" size="sm" variant="secondary" className="w-full h-8 text-xs" disabled={submitting}>
                저장
              </Button>
            </form>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
