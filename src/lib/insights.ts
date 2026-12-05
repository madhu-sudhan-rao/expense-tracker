import { addDays, cycleProgress, monthRange, shiftMonth, type MonthKey } from './dates'
import { formatMoney } from './money'
import { SYSTEM_CATEGORY_IDS, type Category, type Transaction } from './types'

export interface Insight {
  tone: 'good' | 'bad' | 'info'
  text: string
}

const spendable = (t: Transaction) => t.type === 'expense' && !SYSTEM_CATEGORY_IDS.includes(t.categoryId)

/**
 * Compare this cycle so far with the same number of days of the previous cycle,
 * so a half-finished month isn't compared with a full one.
 */
export function buildInsights(
  month: MonthKey,
  current: Transaction[],
  previous: Transaction[],
  cats: Map<string, Category>,
  currency: string,
  todayStr: string,
): Insight[] {
  const out: Insight[] = []
  const { done, total } = cycleProgress(month, todayStr)
  const isCurrent = done > 0 && done < total + 1 && todayStr <= monthRange(month)[1]
  const days = isCurrent ? done : total
  const prevFrom = monthRange(shiftMonth(month, -1))[0]
  const prevCut = addDays(prevFrom, days - 1)
  const prev = previous.filter((t) => t.date <= prevCut)

  const sumBy = (list: Transaction[]) => {
    const m = new Map<string, number>()
    let all = 0
    for (const t of list) {
      if (!spendable(t)) continue
      m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amount)
      all += t.amount
    }
    return { m, all }
  }
  const now = sumBy(current)
  const before = sumBy(prev)
  const when = isCurrent ? `vs the same ${days} days last month` : 'vs last month'

  if (before.all > 0 && now.all > 0) {
    const pct = Math.round(((now.all - before.all) / before.all) * 100)
    if (Math.abs(pct) >= 10)
      out.push({
        tone: pct > 0 ? 'bad' : 'good',
        text: `Spending is ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% ${when} (${formatMoney(now.all, currency, { hideZeroDecimals: true })}).`,
      })
  }

  // Biggest category change, ignoring tiny amounts.
  const minAmount = Math.max(50000, before.all * 0.05) // ≥ 500 units or 5% of last month's spend
  let best: { id: string; diff: number; pct: number } | null = null
  for (const id of new Set([...now.m.keys(), ...before.m.keys()])) {
    const a = now.m.get(id) ?? 0
    const b = before.m.get(id) ?? 0
    const diff = a - b
    // Skip categories with nothing yet this period (e.g. rent not due yet) — "down 100%" would mislead.
    if (Math.abs(diff) < minAmount || b === 0 || a === 0) continue
    const pct = Math.round((diff / b) * 100)
    if (Math.abs(pct) < 25) continue
    if (!best || Math.abs(diff) > Math.abs(best.diff)) best = { id, diff, pct }
  }
  if (best) {
    const name = cats.get(best.id)?.name ?? 'A category'
    out.push({
      tone: best.diff > 0 ? 'bad' : 'good',
      text: `${name} is ${best.diff > 0 ? 'up' : 'down'} ${Math.abs(best.pct)}% (${best.diff > 0 ? '+' : '−'}${formatMoney(Math.abs(best.diff), currency, { hideZeroDecimals: true })}) ${when}.`,
    })
  }

  // Top category this cycle.
  const top = [...now.m.entries()].sort((a, b) => b[1] - a[1])[0]
  if (top && now.all > 0) {
    out.push({
      tone: 'info',
      text: `Most spent on ${cats.get(top[0])?.name ?? '?'}: ${formatMoney(top[1], currency, { hideZeroDecimals: true })} (${Math.round((top[1] / now.all) * 100)}% of spending).`,
    })
  }

  // Savings rate.
  const income = current.filter((t) => t.type === 'income' && !SYSTEM_CATEGORY_IDS.includes(t.categoryId)).reduce((s, t) => s + t.amount, 0)
  if (income > 0 && !isCurrent) {
    const rate = Math.round(((income - now.all) / income) * 100)
    out.push({ tone: rate >= 20 ? 'good' : rate < 0 ? 'bad' : 'info', text: `You kept ${rate}% of your income this month.` })
  }
  return out.slice(0, 3)
}
