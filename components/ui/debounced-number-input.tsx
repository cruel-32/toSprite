"use client"

import React, { useEffect, useRef, useState } from 'react'
import { Input } from './input'

interface DebouncedNumberInputProps {
  id?: string
  value: number
  min?: number
  max?: number
  step?: number
  /** How long to wait after the last keystroke before validating & committing. */
  debounceMs?: number
  onCommit: (value: number) => void
  className?: string
  disabled?: boolean
}

/**
 * A number input that doesn't fight the user while they're typing.
 *
 * Plain controlled inputs that clamp/reformat on every keystroke make it
 * impossible to type a value whose intermediate digits fall outside the
 * allowed range (e.g. typing "150" one digit at a time when the previous
 * max was lower). This keeps its own local text while focused, and only
 * parses + clamps + commits the value on blur, Enter, or after the user
 * pauses typing for `debounceMs`.
 */
export function DebouncedNumberInput({
  id,
  value,
  min,
  max,
  step,
  debounceMs = 600,
  onCommit,
  className,
  disabled
}: DebouncedNumberInputProps) {
  const [text, setText] = useState(String(value))
  const editingRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reflect external value changes (drag, "Use Current", etc.) unless the
  // user is actively mid-edit, in which case that would clobber their typing.
  useEffect(() => {
    if (!editingRef.current) {
      setText(String(value))
    }
  }, [value])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const commit = (raw: string) => {
    editingRef.current = false
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }

    let parsed = parseFloat(raw)
    if (isNaN(parsed)) {
      parsed = value
    } else {
      if (min !== undefined) parsed = Math.max(min, parsed)
      if (max !== undefined) parsed = Math.min(max, parsed)
    }

    setText(String(parsed))
    if (parsed !== value) {
      onCommit(parsed)
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    editingRef.current = true
    const raw = e.target.value
    setText(raw)

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => commit(raw), debounceMs)
  }

  const handleBlur = () => {
    commit(text)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commit(text)
      e.currentTarget.blur()
    }
  }

  return (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      disabled={disabled}
      className={className}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  )
}
