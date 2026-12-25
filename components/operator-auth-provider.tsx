"use client"

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { MAX_FILE_SIZE } from '@/lib/utils'

export interface OperatorInfo {
  id: number
  email: string
}

interface OperatorAuthContextValue {
  operator: OperatorInfo | null
  isOperator: boolean
  maxFileSize: number | null
  loading: boolean
  refresh: () => Promise<void>
}

const OperatorAuthContext = createContext<OperatorAuthContextValue>({
  operator: null,
  isOperator: false,
  maxFileSize: MAX_FILE_SIZE,
  loading: true,
  refresh: async () => {},
})

export function OperatorAuthProvider({ children }: { children: React.ReactNode }) {
  const [operator, setOperator] = useState<OperatorInfo | null>(null)
  const [maxFileSize, setMaxFileSize] = useState<number | null>(MAX_FILE_SIZE)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setOperator(data.authenticated ? data.operator : null)
      setMaxFileSize(data.authenticated ? null : (typeof data.maxFileSize === 'number' ? data.maxFileSize : MAX_FILE_SIZE))
    } catch {
      // Keep defaults on transient network error
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <OperatorAuthContext.Provider
      value={{
        operator,
        isOperator: Boolean(operator),
        maxFileSize,
        loading,
        refresh,
      }}
    >
      {children}
    </OperatorAuthContext.Provider>
  )
}

export function useOperatorAuth() {
  return useContext(OperatorAuthContext)
}
