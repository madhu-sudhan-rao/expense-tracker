import type { Frequency } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

export function toDateStr(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const today = () => toDateStr(new Date())

/** "YYYY-MM": a budget month (cycle). With a custom start day, "2026-11" means 25 Nov – 24 Dec. */
export type MonthKey = string

let monthStartDay = 1
/** Day of the month a cycle starts on (1–28), e.g. salary day. */
export function setMonthStartDay(day: number) {
  monthStartDay = Math.min(28, Math.max(1, Math.round(day) || 1))
}
export const getMonthStartDay = () => monthStartDay

/** The cycle a date belongs to. */
export function monthOf(date: string): MonthKey {
  const key = date.slice(0, 7)
  return Number(date.slice(8, 10)) >= monthStartDay ? key : shiftMonth(key, -1)
}
export const currentMonth = () => monthOf(today())

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export function monthRange(month: MonthKey): [string, string] {
  const [y, m] = month.split('-').map(Number)
  if (monthStartDay === 1) {
    const last = new Date(y, m, 0).getDate()
    return [`${month}-01`, `${month}-${pad(last)}`]
  }
  return [`${month}-${pad(monthStartDay)}`, toDateStr(new Date(y, m, monthStartDay - 1))]
}

export function formatMonth(month: MonthKey, short = false) {
  const [y, m] = month.split('-').map(Number)
  if (monthStartDay === 1)
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: short ? 'short' : 'long', year: 'numeric' })
  const [from, to] = monthRange(month)
  const f = (d: string) => parseDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return short ? parseDate(from).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : `${f(from)} – ${f(to)}`
}

/** Days elapsed in a cycle up to `date` (1-based), and its total length. */
export function cycleProgress(month: MonthKey, date = today()) {
  const [from, to] = monthRange(month)
  const total = Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000) + 1
  const done = Math.round((parseDate(date).getTime() - parseDate(from).getTime()) / 86400000) + 1
  return { done: Math.max(0, Math.min(total, done)), total }
}

export function addDays(date: string, n: number) {
  const d = parseDate(date)
  return toDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n))
}

export function formatDate(date: string, style: 'short' | 'long' = 'short') {
  const d = parseDate(date)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: style === 'long' ? 'long' : 'short',
    year: sameYear && style === 'short' ? undefined : 'numeric',
  })
}

export function dayLabel(date: string) {
  const t = today()
  if (date === t) return 'Today'
  const y = toDateStr(new Date(Date.now() - 86400000))
  if (date === y) return 'Yesterday'
  const d = parseDate(date)
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  })
}

/** Whole months from `from` until `to` (at least 1 if `to` is today or later; 0 if it has passed). */
export function monthsUntil(from: string, to: string) {
  if (to < from) return 0
  const a = parseDate(from)
  const b = parseDate(to)
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth())
  if (b.getDate() < a.getDate()) months -= 1
  return Math.max(1, months)
}

/** The n-th (0-based) occurrence of a schedule, anchored to the start date to avoid month-end drift. */
export function occurrenceDate(start: string, freq: Frequency, interval: number, n: number): string {
  const s = parseDate(start)
  const step = n * interval
  switch (freq) {
    case 'daily':
      return toDateStr(new Date(s.getFullYear(), s.getMonth(), s.getDate() + step))
    case 'weekly':
      return toDateStr(new Date(s.getFullYear(), s.getMonth(), s.getDate() + step * 7))
    case 'monthly': {
      const y = s.getFullYear()
      const m = s.getMonth() + step
      const last = new Date(y, m + 1, 0).getDate()
      return toDateStr(new Date(y, m, Math.min(s.getDate(), last)))
    }
    case 'yearly': {
      const y = s.getFullYear() + step
      const last = new Date(y, s.getMonth() + 1, 0).getDate()
      return toDateStr(new Date(y, s.getMonth(), Math.min(s.getDate(), last)))
    }
  }
}

export function describeFrequency(freq: Frequency, interval: number) {
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[freq]
  if (interval === 1) return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[freq]
  return `Every ${interval} ${unit}s`
}

/** Next date (today or later) that falls on `day` of a month, clamped to short months. */
export function nextDayOfMonth(day: number, from = today()) {
  const f = parseDate(from)
  for (let i = 0; i < 2; i++) {
    const y = f.getFullYear()
    const m = f.getMonth() + i
    const last = new Date(y, m + 1, 0).getDate()
    const d = toDateStr(new Date(y, m, Math.min(day, last)))
    if (d >= from) return d
  }
  return from
}

export function daysBetween(from: string, to: string) {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000)
}
